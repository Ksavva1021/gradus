import type { GradusDB, Kind } from './db';
import type { PlanItem, PlanSet, Workout } from './training';

/** name, type, and whether it's a big lift (fewer reps) or a smaller one. */
type Move = [string, Kind, 'big' | 'small'];
const W = (name: string, size: 'big' | 'small' = 'big'): Move => [name, 'weight', size], B = (name: string): Move => [name, 'body', 'small'];
export type Place = 'gym' | 'home';
export type Level = 'new' | 'some' | 'lots';
export interface Program { key: string; name: string; about: string; place: Place; days: [number, number]; workouts: [string, Move[]][]; cycle: (number | null)[]; img: number }

/** Plain, well-known splits. Rest days sit between sessions for the same muscles. */
export const PROGRAMS: Program[] = [
  { key: 'full', name: 'Full body', about: 'Everything twice a week, in two different workouts', place: 'gym', days: [2, 3], img: 0, cycle: [0, null, 1, null, null], workouts: [
    ['Full body A', [W('Leg press'), W('Bench press'), W('Seated row'), W('Shoulder press'), W('Leg curl', 'small'), B('Crunches')]],
    ['Full body B', [W('Romanian deadlift'), W('Incline dumbbell press'), W('Lat pulldown'), W('Lateral raise', 'small'), W('Leg extension', 'small'), W('Calf raise', 'small')]]] },
  { key: 'split', name: 'Upper and lower', about: 'Two days for your upper body, two for your legs', place: 'gym', days: [4, 4], img: 2, cycle: [0, 1, null, 2, 3, null, null], workouts: [
    ['Upper A', [W('Bench press'), W('Seated row'), W('Shoulder press'), W('Lat pulldown'), W('Biceps curl', 'small'), W('Triceps pushdown', 'small')]],
    ['Lower A', [W('Squat'), W('Leg curl', 'small'), W('Leg press'), W('Calf raise', 'small'), B('Crunches')]],
    ['Upper B', [W('Incline dumbbell press'), W('Chest-supported row'), W('Lat pulldown'), W('Lateral raise', 'small'), W('Hammer curl', 'small'), W('Overhead triceps extension', 'small')]],
    ['Lower B', [W('Romanian deadlift'), W('Hip thrust'), W('Leg extension', 'small'), W('Seated calf raise', 'small'), B('Lying leg raise')]]] },
  { key: 'ppl', name: 'Push, pull, legs', about: 'Pushing muscles, pulling muscles, legs, then a day off', place: 'gym', days: [5, 6], img: 1, cycle: [0, 1, 2, null], workouts: [
    ['Push', [W('Bench press'), W('Shoulder press'), W('Incline dumbbell press'), W('Lateral raise', 'small'), W('Triceps pushdown', 'small')]],
    ['Pull', [W('Lat pulldown'), W('Seated row'), W('Rear delt fly', 'small'), W('Biceps curl', 'small'), W('Hammer curl', 'small')]],
    ['Legs', [W('Squat'), W('Romanian deadlift'), W('Leg press'), W('Leg curl', 'small'), W('Calf raise', 'small')]]] },
  { key: 'home', name: 'Home, no equipment', about: 'Your own body weight and a bit of floor', place: 'home', days: [2, 6], img: 3, cycle: [0, null, 1, null], workouts: [
    ['Home A', [B('Push-ups'), B('Bodyweight squat'), B('Glute bridge'), B('Crunches'), B('Back extension on the floor')]],
    ['Home B', [B('Reverse lunge'), B('Pike push-ups'), B('Single-leg glute bridge'), B('Lying leg raise'), B('Mountain climbers')]]] },
  { key: 'homedb', name: 'Home with dumbbells', about: 'A pair of dumbbells is enough', place: 'home', days: [2, 6], img: 4, cycle: [0, null, 1, null], workouts: [
    ['Dumbbells A', [W('Goblet squat'), W('Dumbbell floor press'), W('Dumbbell row'), W('Dumbbell shoulder press'), B('Crunches')]],
    ['Dumbbells B', [W('Dumbbell Romanian deadlift'), B('Push-ups'), W('Dumbbell row'), W('Dumbbell lunge'), W('Lateral raise', 'small'), W('Biceps curl', 'small')]]] },
];
/** Those for this place, the one that fits the number of days first. */
export const programsFor = (place: Place, days: number) => { const far = (p: Program) => Math.max(0, p.days[0] - days, days - p.days[1]); return PROGRAMS.filter((p) => p.place === place).sort((a, b) => far(a) - far(b)); };
const CUE = 'Warm up first with a few light sets.\nStop each set when you could do one or two more with good form.\nRest 2–3 minutes after big lifts, 1–2 after the rest.';

/** Turns a program into your own workouts and cycle, which you can change like any other. */
export async function addProgram(db: GradusDB, uid: string, p: Program, level: Level) {
  const have = new Map((await db.rows('exercises').toArray()).filter((e) => !e.deleted).map((e) => [String(e.name).toLowerCase(), e.id])), n = level === 'new' ? 2 : 3, ids: string[] = [];
  for (const [position, [name, moves]] of p.workouts.entries()) {
    const items: PlanItem[] = [];
    for (const [move, kind, size] of moves) {
      let id = have.get(move.toLowerCase()); if (!id) { id = (await db.save('exercises', { name: move, kind, unit: null })).id; have.set(move.toLowerCase(), id); }
      const set: PlanSet = size === 'big' ? { t: 'work', lo: 8, hi: 12 } : { t: 'work', lo: 10, hi: 15 };
      items.push({ exercise_id: id, sets: Array.from({ length: n }, () => ({ ...set })) });
    }
    ids.push((await db.save('workouts', { name, weekdays: [], position, items, cue: CUE } satisfies Partial<Workout>)).id);
  }
  const cycle = p.cycle.map((i) => (i === null ? null : ids[i]));
  await db.save('settings', { id: uid, cycle, cycles: [{ from: '', cycle }] });
}
