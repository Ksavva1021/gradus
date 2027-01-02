-- cycles: every version of the cycle with the day it began, so old calendar days keep the plan they had.
alter table public.settings add column cycles jsonb not null default '[]', add column targets jsonb not null default '{}', add column height_cm numeric check (height_cm between 50 and 260);
-- One mark per day: a different workout than planned, or the reason there was none.
create table public.day_marks (id uuid primary key, day date not null, status text check (status in ('rest','skipped','injury','sick','away')), workout_id uuid, note text check (char_length(note) <= 300));
create table public.activities (id uuid primary key, day date not null, kind text not null check (char_length(kind) <= 20), name text check (char_length(name) <= 60),
  seconds int check (seconds between 0 and 172800), metres numeric check (metres between 0 and 1000000), bpm int check (bpm between 20 and 260), note text check (char_length(note) <= 300));
-- Body weight, measurements, steps, water: one value per metric per day.
create table public.readings (id uuid primary key, day date not null, metric text not null check (char_length(metric) <= 60), value numeric not null check (value between 0 and 1000000));
-- Goals, and anything a person invents to track. Built-in metrics only get a row once they have a goal.
create table public.trackers (id uuid primary key, key text not null check (char_length(key) <= 60), name text check (char_length(name) <= 60), unit text check (char_length(unit) <= 12),
  goal numeric check (goal between 0 and 1000000), goal_day date, start numeric, position int not null default 0);
do $$
declare t text;
begin
  foreach t in array array['day_marks','activities','readings','trackers'] loop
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
