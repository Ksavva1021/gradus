import type { Exercise, Kind, Row, Unit } from './db';
import { fromKg, today, upNext, type Session, type SetRow, type Workout } from './training';

export type Days = 'all' | 'train' | 'rest';
export interface Meal extends Row { name: string; detail: string | null; days: Days; kcal: number | null; protein: number | null; position: number }
export interface MealLog extends Row { day: string; meal_id: string | null; name: string; kcal: number | null; protein: number | null }
export interface Habit extends Row { name: string; detail: string | null; days: Days; except_workout: string | null; position: number }
export interface HabitLog extends Row { day: string; habit_id: string }

export const shift = (day: string, by: number) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + by)).toISOString().slice(0, 10); };
export const weekOf = (day: string) => shift(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
export const short = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** One id per thing per day, so ticking it on two devices is still one tick. */
export async function dayId(id: string, day: string) {
  const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${id}:${day}`)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Was (or is) this a training day, and for which workout? */
export function dayPlan(day: string, cycle: (string | null)[], sessions: Session[], now = today()): { train: boolean; workoutId: string | null } {
  const done = sessions.filter((s) => !s.deleted && !s.imported && s.day === day).sort((a, b) => b.started_at.localeCompare(a.started_at))[0];
  if (done) return { train: true, workoutId: done.workout_id };
  if (day < now) return { train: false, workoutId: null };
  const n = upNext(cycle, sessions, day);
  return n.rest || !n.workoutId ? { train: false, workoutId: null } : { train: true, workoutId: n.workoutId };
}
export const applies = (x: { days: Days; except_workout?: string | null }, p: { train: boolean; workoutId: string | null }) =>
  (x.days === 'all' || x.days === (p.train ? 'train' : 'rest')) && !(x.except_workout && x.except_workout === p.workoutId);

export interface Metric { key: string; name: string; bars: boolean; unit: string; of: (sets: SetRow[]) => number | null }
const sum = (l: number[]) => l.reduce((a, b) => a + b, 0), max = (l: number[]) => (l.length ? Math.max(...l) : null);
/** Epley estimate. A single rep is already the real thing. */
export const oneRepMax = (kg: number, reps: number) => (reps <= 0 ? 0 : reps === 1 ? kg : kg * (1 + reps / 30));
export function metrics(kind: Kind, u: Unit): Metric[] {
  const km = (s: SetRow[]) => sum(s.map((x) => x.metres ?? 0)) / 1000, min = (s: SetRow[]) => sum(s.map((x) => x.seconds ?? 0)) / 60;
  const reps: Metric = { key: 'reps', name: 'Total reps', bars: true, unit: 'reps', of: (s) => sum(s.map((x) => x.reps ?? 0)) };
  if (kind === 'weight') return [
    { key: 'top', name: 'Heaviest', bars: false, unit: u, of: (s) => max(s.map((x) => fromKg(x.kg ?? 0, u))) },
    { key: 'volume', name: 'Volume', bars: true, unit: u, of: (s) => Math.round(fromKg(sum(s.map((x) => (x.kg ?? 0) * (x.reps ?? 0))), u)) },
    { key: 'max', name: 'One-rep max', bars: false, unit: u, of: (s) => max(s.map((x) => Math.round(fromKg(oneRepMax(x.kg ?? 0, x.reps ?? 0), u) * 2) / 2)) }];
  if (kind === 'level') return [{ key: 'top', name: 'Top level', bars: false, unit: 'level', of: (s) => max(s.map((x) => x.level ?? 0)) }, reps];
  if (kind === 'body') return [reps, { key: 'best', name: 'Best set', bars: false, unit: 'reps', of: (s) => max(s.map((x) => x.reps ?? 0)) }];
  return [{ key: 'km', name: 'Distance', bars: true, unit: 'km', of: (s) => Math.round(km(s) * 100) / 100 }, { key: 'min', name: 'Time', bars: true, unit: 'min', of: (s) => Math.round(min(s)) },
    { key: 'speed', name: 'Speed', bars: false, unit: 'km/h', of: (s) => { const t = s.filter((x) => x.metres && x.seconds); return t.length ? Math.round((km(t) / (min(t) / 60)) * 10) / 10 : null; } }];
}
export interface Point { label: string; long: string; value: number | null }
/** One point per calendar week. Log book results have no real date, so they get their own point in front. */
export function weekly(sets: SetRow[], sessions: Map<string, Session>, m: Metric): Point[] {
  const by = new Map<string, SetRow[]>();
  for (const s of sets) { const w = sessions.get(s.session_id); if (!w || w.deleted || s.deleted) continue; const k = w.imported ? '' : weekOf(w.day); by.set(k, [...(by.get(k) ?? []), s]); }
  const weeks = [...by.keys()].filter(Boolean).sort(), out: Point[] = [];
  if (by.has('')) out.push({ label: 'Log book', long: 'From your log book', value: m.of(by.get('')!) });
  for (let w = weeks[0]; w && w <= weeks[weeks.length - 1]; w = shift(w, 7)) out.push({ label: short(w), long: `Week of ${short(w)}`, value: by.has(w) ? m.of(by.get(w)!) : null });
  return out;
}
export function weekTotals(week: string, sessions: Session[], sets: SetRow[], exercises: Exercise[]) {
  const mine = sessions.filter((s) => !s.deleted && !s.imported && weekOf(s.day) === week), ids = new Set(mine.map((s) => s.id)), weights = new Set(exercises.filter((e) => e.kind === 'weight').map((e) => e.id));
  const l = sets.filter((s) => !s.deleted && ids.has(s.session_id));
  return { workouts: mine.filter((s) => s.finished_at).length, sets: l.length, kg: sum(l.filter((s) => weights.has(s.exercise_id)).map((s) => (s.kg ?? 0) * (s.reps ?? 0))) };
}
export type { Workout };
