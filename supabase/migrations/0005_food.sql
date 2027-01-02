-- nutrition: goal, answers and manual macros. slots: the person's own list of meals, named or numbered.
alter table public.settings add column nutrition jsonb not null default '{}', add column slots jsonb not null default '[]';
alter table public.meals alter column kcal type numeric, alter column protein type numeric, add column carbs numeric check (carbs between 0 and 5000), add column fat numeric check (fat between 0 and 5000);
alter table public.meal_logs alter column kcal type numeric, alter column protein type numeric, add column carbs numeric check (carbs between 0 and 5000), add column fat numeric check (fat between 0 and 5000),
  add column slot text check (char_length(slot) <= 60), add column food_id uuid, add column amount numeric check (amount between 0 and 100000), add column unit text check (char_length(unit) <= 10);

-- A person's own foods, per 100 g or 100 ml. share: null = private, pending = waiting for review.
create table public.foods (id uuid primary key, name text not null check (char_length(name) between 1 and 80), brand text check (char_length(brand) <= 60), basis text not null default 'g' check (basis in ('g','ml')),
  kcal numeric not null check (kcal between 0 and 950), protein numeric not null check (protein between 0 and 100), carbs numeric not null check (carbs between 0 and 100), fat numeric not null check (fat between 0 and 100), fibre numeric check (fibre between 0 and 100),
  serving numeric check (serving between 0 and 5000), serving_name text check (char_length(serving_name) <= 40),
  share text check (share in ('pending','approved','rejected')), reply text check (char_length(reply) <= 200), check (protein + carbs + fat <= 101));
alter table public.foods add column user_id uuid not null default auth.uid() references auth.users(id) on delete cascade, add column updated_at timestamptz not null, add column deleted boolean not null default false, add column synced_at timestamptz not null default now();
create index on public.foods (user_id, synced_at);
create index on public.foods (share) where share = 'pending';
create trigger stamp before insert or update on public.foods for each row execute function public.gradus_stamp();
alter table public.foods enable row level security;
revoke all on public.foods from anon, authenticated;
grant select, insert, update on public.foods to authenticated;
create policy own_select on public.foods for select to authenticated using (user_id = (select auth.uid()));
create policy own_insert on public.foods for insert to authenticated with check (user_id = (select auth.uid()));
create policy own_update on public.foods for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- The list everyone sees. Nobody can write to it directly, only through review_food, and it never says who sent a food.
create table public.shared_foods (id uuid primary key, name text not null check (char_length(name) between 1 and 80), brand text check (char_length(brand) <= 60), basis text not null default 'g' check (basis in ('g','ml')),
  kcal numeric not null check (kcal between 0 and 950), protein numeric not null check (protein between 0 and 100), carbs numeric not null check (carbs between 0 and 100), fat numeric not null check (fat between 0 and 100), fibre numeric check (fibre between 0 and 100),
  serving numeric check (serving between 0 and 5000), serving_name text check (char_length(serving_name) <= 40), source text not null default 'member' check (source in ('typical','member')),
  updated_at timestamptz not null default now(), deleted boolean not null default false, synced_at timestamptz not null default now(), check (protein + carbs + fat <= 101));
create index on public.shared_foods (synced_at);
alter table public.shared_foods enable row level security;
revoke all on public.shared_foods from anon, authenticated;
grant select on public.shared_foods to authenticated;
create policy all_select on public.shared_foods for select to authenticated using (true);

-- Who may review. Filled in by hand in the database; the app can't change it.
create table public.admins (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;
create function public.is_admin() returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.admins where user_id = (select auth.uid())) $$;
create function public.pending_foods() returns table (id uuid, name text, brand text, basis text, kcal numeric, protein numeric, carbs numeric, fat numeric, fibre numeric, serving numeric, serving_name text)
  language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return query select f.id, f.name, f.brand, f.basis, f.kcal, f.protein, f.carbs, f.fat, f.fibre, f.serving, f.serving_name from public.foods f where f.share = 'pending' and not f.deleted order by f.updated_at limit 100;
end $$;
create function public.review_food(food uuid, ok boolean, edited jsonb default null, answer text default null) returns void language plpgsql security definer set search_path = '' as $$
declare f public.foods; e public.foods;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into f from public.foods where id = food and share = 'pending' and not deleted for update;
  if not found then raise exception 'already reviewed'; end if;
  if ok then
    e := jsonb_populate_record(f, coalesce(edited, '{}'));
    insert into public.shared_foods (id, name, brand, basis, kcal, protein, carbs, fat, fibre, serving, serving_name) values (gen_random_uuid(), e.name, e.brand, e.basis, e.kcal, e.protein, e.carbs, e.fat, e.fibre, e.serving, e.serving_name);
  end if;
  update public.foods set share = case when ok then 'approved' else 'rejected' end, reply = left(answer, 200), updated_at = greatest(clock_timestamp(), f.updated_at + interval '1 millisecond') where id = food;
end $$;
revoke execute on function public.is_admin(), public.pending_foods(), public.review_food(uuid, boolean, jsonb, text) from public, anon;
grant execute on function public.is_admin(), public.pending_foods(), public.review_food(uuid, boolean, jsonb, text) to authenticated;
