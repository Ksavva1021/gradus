-- Barcodes, and where a food came from. Foods looked up at Open Food Facts are marked, and can't be sent to the shared list because that data has its own licence.
alter table public.foods add column barcode text check (barcode ~ '^[0-9]{8,14}$'), add column origin text check (origin in ('off')), add constraint off_stays_private check (origin is null or share is null);
alter table public.shared_foods add column barcode text check (barcode ~ '^[0-9]{8,14}$');
drop function public.pending_foods();
create function public.pending_foods() returns table (id uuid, name text, brand text, basis text, kcal numeric, protein numeric, carbs numeric, fat numeric, fibre numeric, serving numeric, serving_name text, barcode text)
  language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return query select f.id, f.name, f.brand, f.basis, f.kcal, f.protein, f.carbs, f.fat, f.fibre, f.serving, f.serving_name, f.barcode from public.foods f where f.share = 'pending' and not f.deleted order by f.updated_at limit 100;
end $$;
create or replace function public.review_food(food uuid, ok boolean, edited jsonb default null, answer text default null) returns void language plpgsql security definer set search_path = '' as $$
declare f public.foods; e public.foods;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into f from public.foods where id = food and share = 'pending' and not deleted for update;
  if not found then raise exception 'already reviewed'; end if;
  if ok then
    e := jsonb_populate_record(f, coalesce(edited, '{}'));
    insert into public.shared_foods (id, name, brand, basis, kcal, protein, carbs, fat, fibre, serving, serving_name, barcode) values (gen_random_uuid(), e.name, e.brand, e.basis, e.kcal, e.protein, e.carbs, e.fat, e.fibre, e.serving, e.serving_name, e.barcode);
  end if;
  update public.foods set share = case when ok then 'approved' else 'rejected' end, reply = left(answer, 200), updated_at = greatest(clock_timestamp(), f.updated_at + interval '1 millisecond') where id = food;
end $$;
revoke execute on function public.pending_foods() from public, anon;
grant execute on function public.pending_foods() to authenticated;

-- Nightly copies inside the database, in a schema the app can't reach. They undo mistakes; they don't survive losing the whole project.
create schema backup;
revoke all on schema backup from public, anon, authenticated;
create table backup.snapshots (taken date not null, tbl text not null, n int not null, rows jsonb not null, primary key (taken, tbl));
alter table backup.snapshots enable row level security;
create function backup.take() returns int language plpgsql set search_path = '' as $$
declare t text; total int := 0; c int;
begin
  for t in select tablename from pg_catalog.pg_tables where schemaname = 'public' order by 1 loop
    execute format('insert into backup.snapshots (taken, tbl, n, rows) select (now() at time zone ''utc'')::date, %L, count(*), coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from public.%I x on conflict (taken, tbl) do update set n = excluded.n, rows = excluded.rows', t, t);
    get diagnostics c = row_count; total := total + c;
  end loop;
  -- Keep two weeks of days and eight weeks of Sundays.
  delete from backup.snapshots where taken < current_date - 56 or (taken < current_date - 14 and extract(isodow from taken) <> 7);
  return total;
end $$;
-- Puts one person's rows back as they were on a day. Rows added since stay. Devices pick it up at their next sync.
create function backup.restore_person(day date, person uuid) returns int language plpgsql set search_path = '' as $$
declare s record; cols text; total int := 0; c int;
begin
  for s in select b.tbl, b.rows from backup.snapshots b join information_schema.columns i on i.table_schema = 'public' and i.table_name = b.tbl and i.column_name = 'user_id' where b.taken = day and b.tbl <> 'admins' loop
    select string_agg(format('%I = excluded.%I', column_name, column_name), ', ') into cols from information_schema.columns where table_schema = 'public' and table_name = s.tbl and column_name not in ('id', 'user_id', 'synced_at');
    execute format('insert into public.%1$I select r.* from jsonb_populate_recordset(null::public.%1$I, (select coalesce(jsonb_agg(x || jsonb_build_object(''updated_at'', clock_timestamp())), ''[]'') from jsonb_array_elements($1) x where x->>''user_id'' = $2)) r on conflict (id) do update set %2$s', s.tbl, cols) using s.rows, person::text;
    get diagnostics c = row_count; total := total + c;
  end loop;
  return total;
end $$;
revoke execute on all functions in schema backup from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('gradus-nightly-backup', '40 1 * * *', 'select backup.take()');
  end if;
end $$;
