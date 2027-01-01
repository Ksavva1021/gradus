-- Gradus foundation. Every row belongs to one person and only that person can read or change it.
-- Rows are never hard-deleted by the app (deleted = true), so a delete made offline reaches every device.

create table public.settings (
  id uuid primary key, unit text not null default 'kg' check (unit in ('kg','lb')),
  kcal_target int, protein_target int
);
create table public.exercises (
  id uuid primary key, name text not null check (char_length(name) between 1 and 80),
  kind text not null check (kind in ('weight','level','body','cardio')),
  unit text check (unit in ('kg','lb'))            -- null: use the person's default
);
create table public.workouts (
  id uuid primary key, name text not null, weekdays int[] not null default '{}', position int not null default 0,
  items jsonb not null default '[]'                 -- [{exercise_id, sets, reps, minutes}]
);
create table public.sessions (
  id uuid primary key, workout_id uuid, name text not null, day date not null,
  started_at timestamptz not null, finished_at timestamptz
);
create table public.sets (
  id uuid primary key, session_id uuid not null, exercise_id uuid not null, position int not null,
  kg numeric, level numeric, reps int, seconds int, metres numeric, note text check (char_length(note) <= 500),
  check (kg is null or level is null)              -- a machine level is never a weight
);
create table public.meals (
  id uuid primary key, name text not null, slot text not null, kcal int, protein int,
  weekdays int[] not null default '{}', position int not null default 0
);
create table public.meal_logs (
  id uuid primary key, day date not null, meal_id uuid, name text not null, kcal int, protein int
);

create function public.gradus_stamp() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.updated_at < old.updated_at then return null; end if;  -- latest edit wins
    new.user_id := old.user_id;
  end if;
  if new.updated_at > clock_timestamp() + interval '5 minutes' then new.updated_at := clock_timestamp(); end if;
  new.synced_at := clock_timestamp();
  return new;
end $$;
revoke execute on function public.gradus_stamp() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['settings','exercises','workouts','sessions','sets','meals','meal_logs'] loop
    execute format('alter table public.%I
      add column user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
      add column updated_at timestamptz not null,
      add column deleted boolean not null default false,
      add column synced_at timestamptz not null default now()', t);
    execute format('create index on public.%I (user_id, synced_at)', t);
    execute format('create trigger stamp before insert or update on public.%I for each row execute function public.gradus_stamp()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('create policy own_select on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy own_insert on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy own_update on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;
