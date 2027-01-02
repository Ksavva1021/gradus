import type { Exercise, GradusDB, Row, Unit } from './db';
import type { Slot } from './food';
import type { Nutrition } from './nutrition';
import type { CycleFrom } from './schedule';

export type SetType = 'top' | 'back' | 'work';
export interface PlanSet { t: SetType; lo: number; hi: number }
export interface PlanItem { exercise_id: string; sets: PlanSet[]; note?: string }
export interface Workout extends Row { name: string; position: number; items: PlanItem[]; cue: string | null }
export interface Session extends Row { workout_id: string | null; name: string; day: string; started_at: string; finished_at: string | null; imported?: boolean }
export interface SetRow extends Row { session_id: string; exercise_id: string; position: number; kg: number | null; level: number | null; reps: number | null; seconds: number | null; metres: number | null; note: string | null }
export interface Settings extends Row { unit: Unit; cycle: (string | null)[]; cycles?: CycleFrom[]; targets?: Targets; height_cm?: number | null; nutrition?: Nutrition; slots?: Slot[] }
export interface Targets { steps?: number; cardio?: number; water?: number }

export const SET_NAME: Record<SetType, string> = { top: 'Top set', back: 'Back-off', work: 'Working set' };
const LB = 2.20462262;
const tidy = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
export const fromKg = (kg: number, u: Unit) => (u === 'lb' ? tidy(kg * LB, 1) : tidy(kg, 2));
export const toKg = (n: number, u: Unit) => (u === 'lb' ? n / LB : n);
/** Reads what someone typed: 7.5 and 7,5 are the same. With `big` (steps, calories), 10,000 and 10.000 are ten thousand. NaN when it isn't a number, null when empty. */
export function read(s: string, big = false): number | null {
  const t = s.trim(); if (!t) return null;
  if (big && /^[1-9]\d{0,2}([.,\s\u202f]\d{3})+$/.test(t)) return Number(t.replace(/\D/g, ''));
  return /^(\d+([.,]\d*)?|[.,]\d+)$/.test(t) ? Number(t.replace(',', '.')) : NaN;
}
export const num = (s: string, big = false) => read(s, big) || 0;
/** True when something is typed that can't be read as a number. */
export const odd = (...l: string[]) => l.some((s) => Number.isNaN(read(s) ?? 0));
export const oddBig = (...l: string[]) => l.some((s) => Number.isNaN(read(s, true) ?? 0));
export const ODD = 'Use plain numbers, like 7.5.';
/** Minutes, also as 45:30 or 1:05:00. */
export function minutes(s: string): number | null {
  const m = /^(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)$/.exec(s.trim());
  return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) + Number(m[3]) / 60 : read(s);
}

export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function describe(s: SetRow, e: Exercise, u: Unit) {
  if (e.kind === 'cardio') return [s.seconds ? `${tidy(s.seconds / 60, 1)} min` : '', s.metres ? `${tidy(s.metres / 1000, 2)} km` : ''].filter(Boolean).join(', ') || '–';
  if (e.kind === 'level') return `Level ${s.level ?? 0} × ${s.reps ?? 0}`;
  if (e.kind === 'body') return `${s.reps ?? 0} reps${s.kg ? ` + ${fromKg(s.kg, u)} ${u}` : ''}`;
  return `${fromKg(s.kg ?? 0, u)} ${u} × ${s.reps ?? 0}`;
}

/** What to beat: the last time this exercise was done, ideally in the same workout (top sets differ between days). */
export async function lastTime(db: GradusDB, exerciseId: string, workoutId: string | null, notSession: string, before?: string) {
  const sets = (await db.rows<SetRow>('sets').where('exercise_id').equals(exerciseId).toArray()).filter((s) => !s.deleted && s.session_id !== notSession);
  const sessions = (await db.rows<Session>('sessions').bulkGet([...new Set(sets.map((s) => s.session_id))])).filter((s): s is Session => !!s && !s.deleted && (!before || !!s.imported || s.started_at < before));
  const newest = (l: Session[]) => l.sort((a, b) => Number(a.imported ?? 0) - Number(b.imported ?? 0) || b.started_at.localeCompare(a.started_at))[0];
  const from = newest(sessions.filter((s) => s.workout_id === workoutId)) ?? newest(sessions);
  return from ? { session: from, sets: sets.filter((s) => s.session_id === from.id).sort((a, b) => a.position - b.position) } : null;
}

/** Fixing an exercise's type keeps its history: the same numbers are reread as levels or as weight. */
export async function changeKind(db: GradusDB, e: Exercise, kind: Exercise['kind'], unit: Unit = 'kg') {
  const u = e.unit ?? unit;
  await db.transaction('rw', db.table('sets'), db.table('exercises'), async () => {
    for (const s of await db.rows<SetRow>('sets').where('exercise_id').equals(e.id).toArray()) {
      if (kind === 'level' && s.level == null && s.kg != null) await db.save('sets', { id: s.id, level: fromKg(s.kg, u), kg: null });
      else if (kind === 'weight' && s.kg == null && s.level != null) await db.save('sets', { id: s.id, kg: toKg(Number(s.level), u), level: null });
    }
    await db.save('exercises', { id: e.id, kind });
  });
}
