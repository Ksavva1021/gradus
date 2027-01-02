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
      const k = Object.keys(r), v = k.map((c) => (r[c] && typeof r[c] === 'object' && ['items', 'cycle', 'cycles', 'targets', 'nutrition', 'slots'].includes(c) ? JSON.stringify(r[c]) : r[c]));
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
  // A new cycle today leaves the past as it was, keeps what was waiting, and carries on from there. Before: after the last workout.
  const two = withCycle(undefined, cycle, ['x', 'b', 'a', 'y'], '2027-01-03');
  expect(run([s('a', '2027-01-01')], [], '2027-01-03', '2027-01-01', '2027-01-04', two)).toBe('done:a missed:b planned:b planned:a');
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

test('targets: the sums are right, and unsafe ones are refused', async () => {
  const { advise, kcalOf, measure } = await import('../src/nutrition'), { addDays } = await import('../src/schedule');
  const me = { goal: 'keep' as const, pace: 0, sex: 'male' as const, age: 30, cm: 180, kg: 80, activity: 1.65 };
  // 10×80 + 6.25×180 − 150 + 5 = 1780; ×1.65 = 2937
  expect(advise(me).target).toEqual({ kcal: 2940, protein: 128, fat: 98, carbs: 387 }); expect(advise(me).lines[0].result).toBe('1,780 kcal');
  expect(Math.abs(kcalOf(advise(me).target!) - 2940)).toBeLessThan(5);
  expect(advise({ ...me, goal: 'lose', pace: 0.5 }).target).toMatchObject({ kcal: 2500, protein: 160 }); // 0.4 kg a week = 440 a day
  expect(advise({ ...me, goal: 'gain', pace: 360 }).target).toMatchObject({ kcal: 3300, protein: 144 });
  expect(advise({ ...me, goal: 'keep', measured: 2600 }).target!.kcal).toBe(2600);
  const small = advise({ goal: 'lose', pace: 0.75, sex: 'female', age: 60, cm: 150, kg: 55, activity: 1.5 }); // 1022 × 1.5 = 1533, a cut of 25% would be 1,149
  expect(small.target!.kcal).toBe(1200);
  expect(advise({ ...me, kg: 130, goal: 'lose', pace: 0.5 }).target!.protein).toBe(194); // counted at BMI 30, not 260 g
  for (const bad of [{ age: 16 }, { goal: 'lose' as const, kg: 58 }, { goal: 'lose' as const, kg: 63 }, { kg: 800 }]) { const a = advise({ ...me, ...bad }); expect(a.target).toBeUndefined(); expect(a.stop).toBeTruthy(); }
  // Eating 2,400 while losing 0.5 kg a week means burning 2,400 + 550.
  const day = (i: number) => addDays('2027-01-01', i), food = new Map(Array.from({ length: 30 }, (_, i) => [day(i), 2400])), w = Array.from({ length: 30 }, (_, i) => ({ day: day(i), kg: 80 - (i * 0.5) / 7 + (i % 2 ? 0.3 : -0.3) }));
  expect(Math.abs(measure(food, w, day(29)).kcal! - 2950)).toBeLessThan(40); expect(measure(food, w, day(29)).perWeek).toBeCloseTo(-0.5, 1);
  expect(measure(food, w.slice(0, 20), day(29)).kcal).toBeUndefined();
});
test('foods: checks, search, meal names and numbers', async () => {
  const { check, search, relabel, DEFAULT_SLOTS, portion } = await import('../src/food');
  const f = (o = {}) => ({ name: 'Oats', brand: null, basis: 'g' as const, kcal: 379, protein: 13.2, carbs: 57.6, fat: 6.5, fibre: 10.1, serving: null, serving_name: null, ...o });
  expect(check(f())).toEqual({ stop: [], wait: [] }); expect(check(f({ kcal: 1586 })).stop).toHaveLength(1); expect(check(f({ carbs: 90 })).stop).toHaveLength(1);
  expect(check(f({ kcal: 250 })).wait[0]).toContain('don’t match'); expect(check(f({ name: 'OATS ' }), [f()]).wait[0]).toContain('already');
  const l = (await pg.query<any>('select * from shared_foods')).rows.map((x) => ({ ...x, ...Object.fromEntries(['kcal', 'protein', 'carbs', 'fat', 'fibre'].map((k) => [k, Number(x[k])])) }));
  expect(l.length).toBeGreaterThan(100); for (const x of l) expect([x.name, check(x)]).toEqual([x.name, { stop: [], wait: [] }]);
  expect(search(l, 'chick bre')[0].name).toContain('Chicken breast'); expect(search(l, 'rice')[0].name).toMatch(/^Rice/); expect(search(l, 'zzz')).toEqual([]);
  expect(portion(f(), 50)).toEqual({ kcal: 190, protein: 6.6, carbs: 28.8, fat: 3.3 });
  const nums = relabel(DEFAULT_SLOTS, 'numbers'); expect(nums.map((s) => s.name)).toEqual(['Meal 1', 'Pre-workout', 'Post-workout', 'Meal 2', 'Meal 3', 'Meal 4']); expect(nums.map((s) => s.id)).toEqual(DEFAULT_SLOTS.map((s) => s.id));
  const five = Array.from({ length: 5 }, (_, i) => ({ id: `${i}`, name: `Meal ${i + 1}`, kind: 'main' as const })); expect(relabel(five, 'names').map((s) => s.name)).toEqual(['Breakfast', 'Snack 1', 'Lunch', 'Snack 2', 'Dinner']);
});
test('shared foods: private until the reviewer approves, and only the reviewer can', async () => {
  const mine = device(), other = device(), r = remote(ME), fr = remote(FRIEND);
  await pg.exec(`insert into admins values ('${ME}')`);
  const food = { brand: 'Test', basis: 'g', kcal: 200, protein: 20, carbs: 20, fat: 4.4, fibre: 0, serving: 60, serving_name: 'bar', share: 'pending' };
  const a = await other.save('foods', { ...food, name: 'Bar A' }), b = await other.save('foods', { ...food, name: 'Bar B' }); await other.save('foods', { ...food, name: 'Secret', share: null }); await syncOnce(other, fr);
  await syncOnce(mine, r); expect(await mine.rows('foods').count()).toBe(0);
  await expect(as(FRIEND, (q) => q('select * from pending_foods()'))).rejects.toThrow('not allowed'); await expect(as(FRIEND, (q) => q('select review_food($1, true)', [a.id]))).rejects.toThrow('not allowed');
  await expect(as(FRIEND, (q) => q(`insert into shared_foods (id,name,kcal,protein,carbs,fat) values (gen_random_uuid(),'x',1,0,0,0)`))).rejects.toThrow('permission denied'); await expect(as(FRIEND, (q) => q(`insert into admins values ('${FRIEND}')`))).rejects.toThrow('permission denied');
  const wait = await as(ME, (q) => q('select * from pending_foods()')); expect(wait.map((x) => x.name).sort()).toEqual(['Bar A', 'Bar B']); expect(Object.keys(wait[0])).not.toContain('user_id');
  await as(ME, (q) => q('select review_food($1, true, $2)', [a.id, JSON.stringify({ name: 'Protein bar A' })])); await as(ME, (q) => q('select review_food($1, false, null, $2)', [b.id, 'No such product']));
  await expect(as(ME, (q) => q('select review_food($1, true)', [a.id]))).rejects.toThrow('already reviewed');
  await syncOnce(mine, r); await syncOnce(other, fr);
  expect((await mine.rows('shared_foods').toArray()).filter((x) => x.source === 'member').map((x) => x.name)).toEqual(['Protein bar A']);
  expect(await other.rows('foods').get(a.id)).toMatchObject({ share: 'approved' }); expect(await other.rows('foods').get(b.id)).toMatchObject({ share: 'rejected', reply: 'No such product' });
  expect(await other.pending()).toBe(0);
});

test('diet styles: splits add up, grams are right, risky ones come with a warning', async () => {
  const { STYLES, grams, cautions } = await import('../src/styles'), { advise, kcalOf } = await import('../src/nutrition');
  const me = { goal: 'lose' as const, pace: 0.5, sex: 'male' as const, age: 30, cm: 180, kg: 80, activity: 1.65 };
  for (const s of STYLES) {
    if (s.split) expect([s.key, s.split.protein + s.split.carbs + s.split.fat]).toEqual([s.key, 100]);
    expect(s.sources.length).toBeGreaterThan(0); const a = advise({ ...me, style: s.key }); expect(a.target!.kcal).toBe(2500); expect(Math.abs(kcalOf(a.target!) - 2500)).toBeLessThan(8);
  }
  expect(grams(2500, { protein: 40, carbs: 50, fat: 10 })).toEqual({ protein: 250, carbs: 313, fat: 28 });
  expect(advise({ ...me, style: 'lean' }).cautions!.join()).toMatch(/3\.1 g per kg.*only 10%/s); expect(advise({ ...me, style: 'keto' }).cautions!.join()).toContain('keto level');
  expect(advise({ ...me, style: 'hiprot' }).cautions).toHaveLength(1); expect(advise({ ...me, style: 'balanced' }).cautions).toEqual([]);
  expect(advise({ ...me, style: 'own', split: { protein: 30, carbs: 50, fat: 20 } }).target).toMatchObject({ protein: 188, carbs: 313, fat: 56 });
  expect(cautions({ protein: 60, carbs: 300, fat: 60 }, 2000, 80)[0]).toContain('only 0.8 g'); expect(advise({ ...me, age: 15, style: 'keto' }).target).toBeUndefined();
});
test('barcodes: bad reads are refused, and messy answers are handled', async () => {
  const { cleanCode, fromOff, lookUp } = await import('../src/barcode');
  expect(cleanCode('3017620422003')).toBe('3017620422003'); expect(cleanCode('3017620422004')).toBeNull(); expect(cleanCode('036000291452')).toBe('0036000291452'); expect(cleanCode('96385074')).toBe('96385074'); expect(cleanCode('123')).toBeNull();
  const p = { product_name: ' Skyr ', brands: 'Arla, Arla Foods', serving_quantity: '150', nutriments: { 'energy-kcal_100g': 64, proteins_100g: '11', carbohydrates_100g: 4, fat_100g: 0.2 } };
  expect(fromOff(p, '1')).toMatchObject({ name: 'Skyr', brand: 'Arla', kcal: 64, protein: 11, serving: 150, basis: 'g' }); expect(fromOff({ nutriments: { energy_100g: 418.4 } }, '1')).toMatchObject({ kcal: 100, protein: undefined });
  const say = (status: number, body = {}) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  expect(await lookUp('1', say(404))).toBeNull(); expect((await lookUp('1', say(200, { product: p })))?.name).toBe('Skyr'); await expect(lookUp('1', say(503))).rejects.toThrow(); await expect(lookUp('1', (async () => { throw new TypeError('fetch'); }) as any)).rejects.toThrow();
});
test('nightly backup: one person can be put back, nobody else is touched, and the app can’t reach it', async () => {
  const a = device(), b = device(), r = remote(ME), fr = remote(FRIEND);
  const e = await a.save('exercises', bench), s = await a.save('settings', { id: ME, unit: 'kg', cycle: [e.id, null] }), f = await b.save('exercises', { ...bench, name: 'Theirs' }); await syncOnce(a, r); await syncOnce(b, fr);
  await pg.exec('select backup.take()'); await pg.exec('select backup.take()');
  await a.remove('exercises', e.id); await a.save('settings', { id: s.id, cycle: [] }); const later = await a.save('exercises', { ...bench, name: 'Later' }); await b.save('exercises', { id: f.id, name: 'Theirs, edited' }); await syncOnce(a, r); await syncOnce(b, fr);
  await pg.query('select backup.restore_person(current_date, $1)', [ME]); await syncOnce(a, r); await syncOnce(b, fr);
  expect(await a.rows('exercises').get(e.id)).toMatchObject({ deleted: false, name: 'Bench press' }); expect((await a.rows('settings').get(ME))?.cycle).toEqual([e.id, null]); expect((await a.rows('exercises').get(later.id))?.name).toBe('Later'); expect((await b.rows('exercises').get(f.id))?.name).toBe('Theirs, edited');
  await expect(as(ME, (q) => q('select * from backup.snapshots'))).rejects.toThrow('permission denied'); await expect(as(ME, (q) => q('select backup.take()'))).rejects.toThrow('permission denied');
  // Old days go, recent ones and Sundays stay.
  await pg.exec(`insert into backup.snapshots select d::date, 'x', 0, '[]' from generate_series(current_date - 80, current_date - 1, interval '1 day') d; select backup.take()`);
  const kept = (await pg.query<any>(`select (current_date - taken) as age, extract(isodow from taken)::int as dow from backup.snapshots where tbl = 'x'`)).rows; expect(Math.max(...kept.map((x) => x.age))).toBeLessThanOrEqual(56); expect(kept.every((x) => x.age <= 14 || x.dow === 7)).toBe(true); expect(kept.filter((x) => x.age <= 14)).toHaveLength(14);
});

test('two devices changing different settings keep both, and an empty device wipes nothing', async () => {
  const phone = device(), pc = device(), late = device(), r = remote(ME);
  await phone.save('settings', { id: ME, unit: 'kg', cycle: ['a', null], height_cm: 178, targets: { steps: 1, water: 2 } });
  await syncOnce(phone, r); await syncOnce(pc, r);
  await phone.save('settings', { id: ME, cycle: ['a', null, null] }); await syncOnce(phone, r);
  await pc.save('settings', { id: ME, unit: 'lb' }); await syncOnce(pc, r); await syncOnce(phone, r);
  await late.save('settings', { id: ME, height_cm: 181 }); await syncOnce(late, r); await syncOnce(phone, r); await syncOnce(pc, r);
  for (const d of [phone, pc, late]) expect(await d.rows('settings').get(ME)).toMatchObject({ unit: 'lb', cycle: ['a', null, null], height_cm: 181, targets: { water: 2, steps: 1 }, dirty: 0 });
  // The same setting on both: the newest edit wins, also when the older one arrives last.
  await phone.save('settings', { id: ME, unit: 'kg' }); await new Promise((ok) => setTimeout(ok, 5)); await pc.save('settings', { id: ME, unit: 'lb', height_cm: 180 }); await pc.save('settings', { id: ME, unit: 'lb' });
  await syncOnce(pc, r); await syncOnce(phone, r); await syncOnce(pc, r);
  expect((await pc.rows('settings').get(ME))?.height_cm).toBe(180); expect((await phone.rows('settings').get(ME))?.unit).toBe((await pc.rows('settings').get(ME))?.unit);
});
test('settings left unsent by an older version are still sent whole after an update', async () => {
  const d = device(), r = remote(ME); await d.save('settings', { id: ME, unit: 'kg', cycle: ['a'] }); await syncOnce(d, r);
  const row = (await d.rows('settings').get(ME))!; await d.rows('settings').put({ ...row, cycle: ['a', null, null], dirty: 1, updated_at: new Date(Date.parse(row.updated_at) + 1).toISOString() });
  await d.save('settings', { id: ME, unit: 'lb' }); await syncOnce(d, r); const pc = device(); await syncOnce(pc, r);
  expect(await pc.rows('settings').get(ME)).toMatchObject({ unit: 'lb', cycle: ['a', null, null] });
});
test('one impossible number does not hold back the rest', async () => {
  const d = device(), r = remote(ME), food = { basis: 'g', kcal: 100, protein: 1, carbs: 1, fat: 1 };
  await d.save('foods', { ...food, name: 'Bad', fibre: 150 }); await d.save('foods', { ...food, name: 'Good', fibre: 1 });
  await expect(syncOnce(d, r)).rejects.toThrow(); expect(await d.pending()).toBe(1);
  const pc = device(); await syncOnce(pc, r); expect((await pc.rows('foods').toArray()).map((f) => f.name)).toEqual(['Good']);
  const { check } = await import('../src/food'), f = { ...food, name: 'Oats', brand: null, fibre: 1, serving: null, serving_name: null } as const;
  expect(check({ ...f, basis: 'g', fibre: 150 }).stop).toHaveLength(1); expect(check({ ...f, basis: 'g', serving: 6000 }).stop).toHaveLength(1);
});
test('editing the cycle and putting it back changes nothing, and adding to it keeps your place', async () => {
  const { schedule, withCycle } = await import('../src/schedule');
  const s = (w: string, day: string) => ({ id: day, workout_id: w, name: w, day, started_at: `${day}T10:00:00Z`, finished_at: `${day}T11:00:00Z`, deleted: false, updated_at: '' }) as any;
  const plan = (c: any, done: any[], now: string, to: string) => [...schedule(c, done, [], now, to, now).values()].map((d) => d.plan);
  const c = ['u', null, 'l', 'f', null], done = [s('u', '2027-01-01')], now = '2027-01-03', to = '2027-01-06', was = plan([{ from: '', cycle: c }], done, now, to);
  expect(was).toEqual(['l', 'f', null, 'u']);
  const more = withCycle(undefined, c, [...c, null], now); expect(withCycle(more, [...c, null], c, now)).toHaveLength(1);
  expect(plan(more, done, now, to)).toEqual(['l', 'f', null, null]);
  const twice = ['a', 'b', 'a', 'f'], three = [s('a', '2027-01-01'), s('b', '2027-01-02'), s('a', '2027-01-03')];
  expect(plan(withCycle(undefined, twice, [...twice, null], '2027-01-04'), three, '2027-01-04', '2027-01-05')).toEqual(['f', null]);
});
test('numbers as people type them', async () => {
  const { read, num, odd, oddBig, minutes } = await import('../src/training');
  expect([read('7,5'), read('7.5'), read(' 80 '), read('')]).toEqual([7.5, 7.5, 80, null]);
  expect([num('10,000', true), num('1.500', true), num('8 450', true), num('1,5', true)]).toEqual([10000, 1500, 8450, 1.5]);
  expect([odd('abc'), odd('-5'), odd('7:30'), odd('1 000'), odd('12', '7,5', '')]).toEqual([true, true, true, true, false]); expect([num('0,125', true), oddBig('1 000')]).toEqual([0.125, false]);
  expect([minutes('45'), minutes('45:30'), minutes('1:05:00')]).toEqual([45, 45.5, 65]);
});
test('changing the type there and back keeps the numbers, and older workouts look back, not ahead', async () => {
  const { changeKind, lastTime } = await import('../src/training'), d = device(), ex = async (id: string) => (await d.rows('exercises').get(id)) as any;
  const e = await d.save('exercises', { name: 'Press', kind: 'level', unit: null }), day = (n: number) => `2027-01-0${n}`;
  for (const n of [1, 2, 3]) { await d.save('sessions', { id: `s${n}`, workout_id: 'w', day: day(n), started_at: `${day(n)}T10:00:00Z` }); await d.save('sets', { session_id: `s${n}`, exercise_id: e.id, position: 1, level: n + 3, kg: null, reps: 8 }); }
  for (const k of ['body', 'level', 'weight', 'level'] as const) await changeKind(d, await ex(e.id), k, 'lb');
  expect((await d.rows('sets').toArray()).map((s) => s.level).sort()).toEqual([4, 5, 6]);
  expect((await lastTime(d, e.id, 'w', 's2', `${day(2)}T10:00:00Z`))?.session.id).toBe('s1'); expect(await lastTime(d, e.id, 'w', 's1', `${day(1)}T10:00:00Z`)).toBeNull();
});
test('meal names survive a trip to numbers and back', async () => {
  const { relabel, isNumbered } = await import('../src/food'), l = [['a', 'Breakfast', 'main'], ['b', 'Work canteen', 'main'], ['c', 'Dinner', 'main'], ['d', 'Snacks', 'snack']].map(([id, name, kind]) => ({ id, name, kind })) as any;
  const n = relabel(l, 'numbers'); expect(isNumbered(n)).toBe(true); expect(isNumbered(l)).toBe(false); expect(relabel(n, 'names')).toEqual(l);
});
