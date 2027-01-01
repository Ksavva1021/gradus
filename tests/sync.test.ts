import 'fake-indexeddb/auto';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeEach, expect, test } from 'vitest';
import { GradusDB, type Row, type TableName } from '../src/db';
import { syncOnce, type Remote } from '../src/sync';

// Runs the real schema in a real Postgres, as the same "authenticated" role Supabase uses.
const ME = '00000000-0000-4000-8000-000000000001', FRIEND = '00000000-0000-4000-8000-000000000002';
let pg: PGlite, n = 0;
const as = <T,>(user: string, f: (q: (s: string, p?: unknown[]) => Promise<any[]>) => Promise<T>) =>
  pg.transaction(async (tx) => {
    await tx.exec(`set local role authenticated; set local request.uid = '${user}'`);
    return f(async (s, p) => (await tx.query(s, p)).rows as any[]);
  });
const remote = (user: string): Remote => ({
  push: (t, rows) => as(user, async (q) => {
    for (const r of rows) {
      const k = Object.keys(r), v = k.map((c) => (r[c] && typeof r[c] === 'object' && (c === 'items' || c === 'cycle') ? JSON.stringify(r[c]) : r[c]));
      await q(`insert into ${t} (${k}) values (${k.map((_, i) => `$${i + 1}`)}) on conflict (id) do update set ${k.map((c) => `${c}=excluded.${c}`)}`, v);
    }
  }),
  pull: (t, since, offset, limit) => as(user, async (q) =>
    (await q(`select to_jsonb(x) as j from ${t} x where synced_at >= $1 order by synced_at, id offset $2 limit $3`, [since, offset, limit])).map((r) => r.j)),
});
const device = () => new GradusDB(`d${++n}`);
const bench = { name: 'Bench press', kind: 'weight', unit: null };

beforeEach(async () => {
  pg = new PGlite();
  await pg.exec(`create role anon; create role authenticated; create schema auth; grant usage on schema auth to authenticated, anon;
    create table auth.users (id uuid primary key); insert into auth.users values ('${ME}'), ('${FRIEND}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;`);
  for (const f of readdirSync('supabase/migrations').sort()) await pg.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
});

test('a save on the phone reaches the PC', async () => {
  const phone = device(), pc = device(), r = remote(ME);
  const e = await phone.save('exercises', bench);
  expect(await phone.pending()).toBe(1);
  await syncOnce(phone, r); await syncOnce(pc, r);
  expect(await phone.pending()).toBe(0);
  expect((await pc.rows('exercises').get(e.id))?.name).toBe('Bench press');
});
test('with no connection nothing is lost and it sends later', async () => {
  const phone = device(), dead: Remote = { push: () => Promise.reject(new Error('fetch')), pull: () => Promise.reject(new Error('fetch')) };
  await phone.save('exercises', bench);
  await expect(syncOnce(phone, dead)).rejects.toThrow();
  expect(await phone.pending()).toBe(1);
  await syncOnce(phone, remote(ME));
  expect(await phone.pending()).toBe(0);
});
test('the latest edit wins, whichever device syncs first', async () => {
  for (const phoneFirst of [true, false]) {
    const phone = device(), pc = device(), r = remote(ME);
    const e = await phone.save('exercises', bench);
    await syncOnce(phone, r); await syncOnce(pc, r);
    await phone.save('exercises', { id: e.id, name: 'older' });
    await new Promise((ok) => setTimeout(ok, 5));
    await pc.save('exercises', { id: e.id, name: 'newer' });
    for (const d of phoneFirst ? [phone, pc, phone] : [pc, phone, pc]) await syncOnce(d, r);
    expect((await phone.rows('exercises').get(e.id))?.name).toBe('newer');
    expect((await pc.rows('exercises').get(e.id))?.name).toBe('newer');
  }
});
test('a delete reaches the other device', async () => {
  const phone = device(), pc = device(), r = remote(ME);
  const e = await phone.save('exercises', bench);
  await syncOnce(phone, r); await syncOnce(pc, r);
  await pc.remove('exercises', e.id); await syncOnce(pc, r); await syncOnce(phone, r);
  expect((await phone.rows('exercises').get(e.id))?.deleted).toBe(true);
});
test('an edit made while sending is not lost', async () => {
  const phone = device(), r = remote(ME), e = await phone.save('exercises', bench);
  await syncOnce(phone, { ...r, push: async (t, rows) => { await r.push(t, rows); if (t === 'exercises') await phone.save('exercises', { id: e.id, name: 'mid-send' }); } });
  expect(await phone.pending()).toBe(1);
  await syncOnce(phone, r);
  expect((await pg.query<any>('select name from exercises')).rows[0].name).toBe('mid-send');
});
test('friends cannot read or change each other', async () => {
  const mine = device(), e = await mine.save('exercises', bench);
  await syncOnce(mine, remote(ME));
  const theirs = device(); await syncOnce(theirs, remote(FRIEND));
  expect(await theirs.rows('exercises').count()).toBe(0);
  await expect(remote(FRIEND).push('exercises', [{ ...e, name: 'hacked', updated_at: new Date(Date.now() + 1000).toISOString(), dirty: undefined } as Row].map(({ dirty: _, ...x }) => x as Row))).rejects.toThrow();
  expect(await as(FRIEND, (q) => q(`update exercises set name='hacked' returning id`))).toEqual([]);
  expect((await pg.query<any>('select name from exercises')).rows[0].name).toBe('Bench press');
});
test('visitors without a login get nothing, and a level can never be a weight', async () => {
  for (const t of ['settings', 'exercises', 'workouts', 'sessions', 'sets', 'meals', 'meal_logs'] as TableName[])
    await expect(pg.transaction(async (tx) => { await tx.exec('set local role anon'); await tx.query(`select * from ${t}`); })).rejects.toThrow(/permission denied/);
  const d = device(); await d.save('sets', { session_id: crypto.randomUUID(), exercise_id: crypto.randomUUID(), position: 1, kg: 5, level: 5 });
  await expect(syncOnce(d, remote(ME))).rejects.toThrow(/check/);
});
test('more than one page of history syncs', async () => {
  const phone = device(), pc = device(), r = remote(ME);
  for (let i = 0; i < 620; i++) await phone.save('exercises', { ...bench, name: `e${i}` });
  await syncOnce(phone, r); await syncOnce(pc, r);
  expect(await pc.rows('exercises').count()).toBe(620);
}, 30_000);

test('the cycle moves on by workouts, with rest days in between', async () => {
  const { upNext } = await import('../src/training');
  const cycle = ['a', 'b', 'c', null, 'd', 'e', null];
  const s = (workout_id: string, day: string, extra = {}) => ({ id: day, updated_at: '', deleted: false, workout_id, name: '', day, started_at: `${day}T10:00:00Z`, finished_at: `${day}T11:00:00Z`, ...extra });
  const at = (l: any[], d: string) => upNext(cycle, l, d);
  expect(at([], '2027-01-01')).toEqual({ workoutId: 'a', rest: false, doneToday: false });
  expect(at([s('c', '2026-12-31', { imported: true })], '2027-01-01').workoutId).toBe('a');
  expect(at([s('a', '2027-01-01')], '2027-01-01')).toEqual({ workoutId: 'b', rest: false, doneToday: true });
  expect(at([s('a', '2027-01-01')], '2027-01-09')).toEqual({ workoutId: 'b', rest: false, doneToday: false });
  expect(at([s('c', '2027-01-01')], '2027-01-02')).toEqual({ workoutId: 'd', rest: true, doneToday: false });
  expect(at([s('c', '2027-01-01')], '2027-01-03')).toEqual({ workoutId: 'd', rest: false, doneToday: false });
  expect(at([s('e', '2027-01-01')], '2027-01-03').workoutId).toBe('a');
});
test('what to beat comes from the same workout, and a corrected machine keeps its history', async () => {
  const { lastTime, changeKind } = await import('../src/training');
  const d = device(), e = await d.save('exercises', bench);
  const add = async (w: string, day: string, kg: number, imported = false) => {
    const s = await d.save('sessions', { workout_id: w, name: w, day, started_at: `${day}T10:00:00Z`, finished_at: `${day}T11:00:00Z`, imported });
    await d.save('sets', { session_id: s.id, exercise_id: e.id, position: 1, kg, level: null, reps: 8 }); return s.id;
  };
  await add('a', '2027-12-31', 5, true); await add('a', '2027-01-01', 60); await add('b', '2027-01-05', 50);
  expect((await lastTime(d, e.id, 'a', ''))?.sets[0].kg).toBe(60);
  expect((await lastTime(d, e.id, 'new', ''))?.sets[0].kg).toBe(50);
  await changeKind(d, e as any, 'level');
  expect((await lastTime(d, e.id, 'a', ''))?.sets[0]).toMatchObject({ kg: null, level: 60, reps: 8 });
});
