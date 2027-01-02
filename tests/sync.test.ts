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

test('the schedule: missed days wait, swaps keep the other workout, skips drop it', async () => {
  const { schedule, withCycle } = await import('../src/schedule');
  const cycle = ['a', 'b', 'c', null, 'd', 'e', null], all = [{ from: '', cycle }];
  const s = (workout_id: string, day: string, extra = {}) => ({ id: day + workout_id, updated_at: '', deleted: false, workout_id, name: '', day, started_at: `${day}T10:00:00Z`, finished_at: `${day}T11:00:00Z`, ...extra });
  const m = (day: string, status: any, workout_id: string | null = null) => ({ id: day, updated_at: '', deleted: false, day, status, workout_id, note: null });
  const run = (ses: any[], marks: any[], now: string, from: string, to: string, cy: any = all) => [...schedule(cy, ses, marks, from, to, now).values()].map((x) => `${x.label}:${x.plan === undefined ? '' : x.plan ?? '-'}`).join(' ');
  expect(run([], [], '2027-01-02', '2027-01-01', '2027-01-06')).toBe('none: planned:a planned:b planned:c rest:- planned:d');
  expect(run([s('c', '2026-12-31', { imported: true })], [], '2027-01-01', '2027-01-01', '2027-01-01')).toBe('planned:a');
  // Missed on the 2nd and 3rd: b is still next on the 4th.
  expect(run([s('a', '2027-01-01')], [], '2027-01-04', '2027-01-01', '2027-01-06')).toBe('done:a missed:b missed:b planned:b planned:c rest:-');
  expect(run([s('a', '2027-01-01'), s('b', '2027-01-02'), s('c', '2027-01-03')], [], '2027-01-04', '2027-01-04', '2027-01-05')).toBe('rest:- planned:d');
  // Training through a rest day uses it up.
  expect(run([s('a', '2027-01-01'), s('b', '2027-01-02'), s('c', '2027-01-03'), s('d', '2027-01-04')], [], '2027-01-05', '2027-01-05', '2027-01-06')).toBe('planned:e rest:-');
  // Swap: c tomorrow, and b comes straight after instead of getting lost.
  expect(run([s('a', '2027-01-01')], [m('2027-01-02', null, 'c')], '2027-01-01', '2027-01-02', '2027-01-05')).toBe('planned:c planned:b rest:- planned:d');
  // Moved onto a rest day: the rest comes the day after.
  expect(run([s('a', '2027-01-01'), s('b', '2027-01-02'), s('c', '2027-01-03')], [m('2027-01-04', null, 'd')], '2027-01-03', '2027-01-04', '2027-01-06')).toBe('planned:d rest:- planned:e');
  expect(run([s('a', '2027-01-01'), s('c', '2027-01-02')], [], '2027-01-03', '2027-01-03', '2027-01-04')).toBe('planned:b rest:-');
  expect(run([s('a', '2027-01-01')], [m('2027-01-02', 'skipped')], '2027-01-02', '2027-01-02', '2027-01-04')).toBe('skipped:b planned:c rest:-');
  expect(run([s('a', '2027-01-01')], [m('2027-01-02', 'injury'), m('2027-01-03', 'injury')], '2027-01-04', '2027-01-02', '2027-01-04')).toBe('injury:- injury:- planned:b');
  expect(run([s('a', '2027-01-01')], [m('2027-01-02', 'rest')], '2027-01-02', '2027-01-02', '2027-01-03')).toBe('rest:- planned:b');
  // An unfinished workout is shown as such and doesn't count as done.
  expect(run([s('a', '2027-01-01'), s('b', '2027-01-02', { finished_at: null })], [], '2027-01-03', '2027-01-02', '2027-01-03')).toBe('open:b planned:b');
  // A new cycle today leaves the past as it was and carries on after the last workout.
  const two = withCycle(undefined, cycle, ['x', 'b', 'a', 'y'], '2027-01-03');
  expect(run([s('a', '2027-01-01')], [], '2027-01-03', '2027-01-01', '2027-01-04', two)).toBe('done:a missed:b planned:y planned:x');
  expect(withCycle(two, [], ['z'], '2027-01-03')).toHaveLength(2);
  // The same workout twice in a cycle
  expect(run([s('a', '2027-01-01'), s('b', '2027-01-02')], [], '2027-01-03', '2027-01-03', '2027-01-04', [{ from: '', cycle: ['a', 'b', 'a', 'c'] }])).toBe('planned:a planned:c');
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

test('weekly charts, one-rep max and the log book point', async () => {
  const { metrics, weekly, weekOf } = await import('../src/stats');
  expect(weekOf('2027-01-03')).toBe('2026-12-28'); expect(weekOf('2027-01-04')).toBe('2027-01-04');
  const ses = (id: string, day: string, imported = false) => [id, { id, day, imported, deleted: false }] as any, map = new Map<string, any>([ses('log', '2026-12-31', true), ses('a', '2027-01-01'), ses('b', '2027-01-03'), ses('c', '2027-01-13')]);
  const set = (session_id: string, kg: number, reps: number) => ({ session_id, kg, reps, deleted: false }) as any;
  const sets = [set('log', 20, 8), set('a', 50, 10), set('b', 60, 5), set('c', 60, 1)], [top, vol, max] = metrics('weight', 'kg');
  expect(weekly(sets, map, top).map((p) => p.value)).toEqual([20, 60, null, 60]);
  expect(weekly(sets, map, vol).map((p) => p.value)).toEqual([160, 800, null, 60]);
  expect(weekly(sets, map, max).map((p) => p.value)).toEqual([25.5, 70, null, 60]);
  expect(metrics('cardio', 'kg')[2].of([{ seconds: 600, metres: 2000 } as any])).toBe(12);
});
test('the menu and checklist follow the cycle, and a tick on two devices is one tick', async () => {
  const { applies, dayId, dayPlan } = await import('../src/stats'), { schedule } = await import('../src/schedule');
  const s = (workout_id: string, day: string) => ({ workout_id, day, started_at: `${day}T10:00:00Z`, finished_at: `${day}T11:00:00Z`, deleted: false }) as any;
  const on = (ses: any[], day: string, now = day) => dayPlan(schedule([{ from: '', cycle: ['push', 'legs', null] }], ses, [], day, day, now).get(day));
  const cardio = { days: 'all' as const, except_workout: 'legs' };
  expect(on([s('push', '2027-01-04')], '2027-01-05')).toEqual({ train: true, workoutId: 'legs' });
  expect(applies(cardio, on([s('push', '2027-01-04')], '2027-01-05'))).toBe(false);
  expect(on([s('push', '2027-01-04'), s('legs', '2027-01-05')], '2027-01-06').train).toBe(false);
  expect(on([s('push', '2027-01-04'), s('legs', '2027-01-05')], '2027-01-05', '2027-01-06')).toEqual({ train: true, workoutId: 'legs' });
  const a = device(), b = device(), h = await a.save('habits', { name: 'Steps', detail: null, days: 'all', except_workout: null, position: 0 }), r = remote(ME);
  for (const d of [a, b]) await d.save('habit_logs', { id: await dayId(h.id, '2027-01-05'), day: '2027-01-05', habit_id: h.id });
  await syncOnce(a, r); await syncOnce(b, r); await syncOnce(a, r);
  expect(await a.rows('habit_logs').count()).toBe(1); expect(await b.pending()).toBe(0);
});

test('a backup brings back deleted and changed entries, keeps newer ones, and reaches the cloud', async () => {
  const { makeBackup, restoreBackup, setsCsv } = await import('../src/backup');
  const a = device(), pc = device(), r = remote(ME), e = await a.save('exercises', bench), f = await a.save('exercises', { ...bench, name: 'Row' });
  const s = await a.save('sessions', { workout_id: null, name: 'Push', day: '2027-01-01', started_at: '2027-01-01T10:00:00Z', finished_at: '2027-01-01T11:00:00Z' });
  await a.save('sets', { session_id: s.id, exercise_id: e.id, position: 1, kg: 62.5, level: null, reps: 8, seconds: null, metres: null, note: 'Good, "clean" form' });
  await syncOnce(a, r); const text = JSON.stringify(await makeBackup(a, ME));
  expect((await setsCsv(a)).split('\r\n')[1]).toBe('2027-01-01,Push,Bench press,1,62.5,,8,,,"Good, ""clean"" form"');
  await a.remove('exercises', e.id); await a.save('exercises', { id: f.id, name: 'Oops' }); const g = await a.save('exercises', { ...bench, name: 'New' }); await syncOnce(a, r);
  await expect(restoreBackup(a, FRIEND, text)).rejects.toThrow('another account'); await expect(restoreBackup(a, ME, '{}')).rejects.toThrow('isn’t');
  expect(await restoreBackup(a, ME, text)).toBe(2); expect(await restoreBackup(a, ME, text)).toBe(0);
  await syncOnce(a, r); await syncOnce(pc, r);
  const at = async (id: string) => pc.rows('exercises').get(id);
  expect(await at(e.id)).toMatchObject({ deleted: false, name: 'Bench press' }); expect((await at(f.id))?.name).toBe('Row'); expect((await at(g.id))?.name).toBe('New');
});
