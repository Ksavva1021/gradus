-- Meals follow the cycle: one menu for training days, one for rest days.
alter table public.meals add column days text not null default 'all' check (days in ('all','train','rest')), add column detail text check (char_length(detail) <= 500);
create table public.habits (
  id uuid primary key, name text not null check (char_length(name) between 1 and 80), detail text check (char_length(detail) <= 200),
  days text not null default 'all' check (days in ('all','train','rest')), except_workout uuid, position int not null default 0
);
create table public.habit_logs (id uuid primary key, habit_id uuid not null, day date not null);
do $$
declare t text;
begin
  foreach t in array array['habits','habit_logs'] loop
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
