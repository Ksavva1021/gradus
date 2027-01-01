import type { Exercise, GradusDB, Row, Unit } from './db';

export type SetType = 'top' | 'back' | 'work';
export interface PlanSet { t: SetType; lo: number; hi: number }
export interface PlanItem { exercise_id: string; sets: PlanSet[]; note?: string }
export interface Workout extends Row { name: string; position: number; items: PlanItem[]; cue: string | null }
export interface Session extends Row { workout_id: string | null; name: string; day: string; started_at: string; finished_at: string | null; imported?: boolean }
export interface SetRow extends Row { session_id: string; exercise_id: string; position: number; kg: number | null; level: number | null; reps: number | null; seconds: number | null; metres: number | null; note: string | null }
export interface Settings extends Row { unit: Unit; cycle: (string | null)[] }

export const SET_NAME: Record<SetType, string> = { top: 'Top set', back: 'Back-off', work: 'Working set' };
const LB = 2.20462262;
const tidy = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
export const fromKg = (kg: number, u: Unit) => (u === 'lb' ? tidy(kg * LB, 1) : tidy(kg, 2));
export const toKg = (n: number, u: Unit) => (u === 'lb' ? n / LB : n);
export const num = (s: string) => { const n = parseFloat(s.replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : 0; };

export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayNumber = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };

export function describe(s: SetRow, e: Exercise, u: Unit) {
  if (e.kind === 'cardio') return [s.seconds ? `${tidy(s.seconds / 60, 1)} min` : '', s.metres ? `${tidy(s.metres / 1000, 2)} km` : ''].filter(Boolean).join(', ') || '–';
  if (e.kind === 'level') return `Level ${s.level ?? 0} × ${s.reps ?? 0}`;
  if (e.kind === 'body') return `${s.reps ?? 0} reps${s.kg ? ` + ${fromKg(s.kg, u)} ${u}` : ''}`;
  return `${fromKg(s.kg ?? 0, u)} ${u} × ${s.reps ?? 0}`;
}

/** Where are we in the cycle? Rest days count from the last real workout. */
export function upNext(cycle: (string | null)[], sessions: Session[], day = today()): { workoutId: string | null; rest: boolean; doneToday: boolean } {
  const ids = cycle.filter(Boolean);
  if (!ids.length) return { workoutId: null, rest: false, doneToday: false };
  const last = sessions.filter((s) => !s.deleted && !s.imported && s.finished_at && cycle.includes(s.workout_id))
    .sort((a, b) => b.started_at.localeCompare(a.started_at))[0];
  if (!last) return { workoutId: ids[0], rest: false, doneToday: false };
  let i = cycle.indexOf(last.workout_id), rests = 0;
  do { i = (i + 1) % cycle.length; if (cycle[i] === null) rests++; } while (cycle[i] === null);
  const since = dayNumber(day) - dayNumber(last.day);
  return { workoutId: cycle[i], rest: since >= 1 && since <= rests, doneToday: since === 0 };
}

/** What to beat: the last time this exercise was done, ideally in the same workout (top sets differ between days). */
export async function lastTime(db: GradusDB, exerciseId: string, workoutId: string | null, notSession: string) {
  const sets = (await db.rows<SetRow>('sets').where('exercise_id').equals(exerciseId).toArray()).filter((s) => !s.deleted && s.session_id !== notSession);
  const sessions = (await db.rows<Session>('sessions').bulkGet([...new Set(sets.map((s) => s.session_id))])).filter((s): s is Session => !!s && !s.deleted);
  const newest = (l: Session[]) => l.sort((a, b) => Number(a.imported ?? 0) - Number(b.imported ?? 0) || b.started_at.localeCompare(a.started_at))[0];
  const from = newest(sessions.filter((s) => s.workout_id === workoutId)) ?? newest(sessions);
  return from ? { session: from, sets: sets.filter((s) => s.session_id === from.id).sort((a, b) => a.position - b.position) } : null;
}

/** Fixing an exercise's type keeps its history: the same numbers are reread as levels or as weight. */
export async function changeKind(db: GradusDB, e: Exercise, kind: Exercise['kind']) {
  for (const s of await db.rows<SetRow>('sets').where('exercise_id').equals(e.id).toArray()) {
    if (kind === 'level' && s.kg != null) await db.save('sets', { id: s.id, level: s.kg, kg: null });
    else if (e.kind === 'level' && s.level != null) await db.save('sets', { id: s.id, kg: kind === 'weight' ? s.level : null, level: null });
  }
  await db.save('exercises', { id: e.id, kind });
}
