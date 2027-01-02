import type { Row } from './db';
import type { Session } from './training';

export type Status = 'rest' | 'skipped' | 'injury' | 'sick' | 'away';
export interface Mark extends Row { day: string; status: Status | null; workout_id: string | null; note: string | null }
export interface CycleFrom { from: string; cycle: (string | null)[] }
export type Label = Status | 'done' | 'open' | 'missed' | 'planned' | 'none';
/** plan: a workout id, null for rest, undefined when nothing was planned. */
export interface DayInfo { day: string; label: Label; plan: string | null | undefined; changed: boolean; sessions: Session[]; mark?: Mark }

export const addDays = (day: string, by: number) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + by)).toISOString().slice(0, 10); };
const group = <T extends { day: string }>(l: T[]) => { const m = new Map<string, T[]>(); for (const x of l) m.set(x.day, [...(m.get(x.day) ?? []), x]); return m; };

/** Where to go on in a changed cycle: the spot that best matches what was coming up, or else after the last workout done. */
function place(coming: (string | null)[], cycle: (string | null)[], last: string | null) {
  for (let k = 0; k < coming.length; k++) {
    const run = cycle.map((_, i) => { let n = 0; while (n < cycle.length && k + n < coming.length && cycle[(i + n) % cycle.length] === coming[k + n]) n++; return n; }), best = Math.max(0, ...run);
    if (best) return run.indexOf(best);
  }
  return last ? cycle.indexOf(last) + 1 : 0;
}
/**
 * Replays the cycle day by day. Workouts wait in a queue until they are done or skipped:
 * a missed or injured day moves everything back, and doing a later workout early leaves the earlier one waiting.
 */
export function schedule(cycles: CycleFrom[], sessions: Session[], marks: Mark[], from: string, to: string, now: string): Map<string, DayInfo> {
  const real = sessions.filter((s) => !s.deleted && !s.imported).sort((a, b) => a.started_at.localeCompare(b.started_at)), byDay = group(real);
  const markOn = new Map(marks.filter((m) => !m.deleted).map((m) => [m.day, m]));
  const start = real.find((s) => s.finished_at)?.day ?? now, out = new Map<string, DayInfo>();
  let seg: CycleFrom | undefined, q: (string | null)[] = [], at = 0, last: string | null = null;
  const fill = () => { const c = seg?.cycle ?? []; if (!c.some(Boolean)) { q = []; return; } while (q.length < c.length * 2) q.push(c[at++ % c.length]); };
  // Training straight through a rest day uses the rest up. Moving a workout onto it by hand only swaps the two.
  const take = (id: string, swap = false) => { const i = q.slice(0, seg?.cycle.length).indexOf(id); if (i < 0) return; if (!swap && q.slice(0, i).every((x) => x === null)) q.splice(0, i + 1); else q.splice(i, 1); };

  for (let d = start < from ? start : from; d <= to; d = addDays(d, 1)) {
    const mine = byDay.get(d) ?? [], mark = markOn.get(d), done = mine.filter((s) => s.finished_at), status = mark?.status ?? null;
    if (d >= start) {
      const s = cycles.filter((c) => c.from <= d).pop();
      if (s !== seg) { const was = q; seg = s; q = []; at = s ? place(was, s.cycle, last) : 0; }
      fill();
    }
    const planned = d < start ? undefined : q[0], plan = mark?.workout_id ?? (status && status !== 'skipped' ? null : planned);
    const label: Label = done.length ? 'done' : status ?? (mine.length ? 'open' : plan === null ? 'rest' : plan === undefined ? 'none' : d < now ? 'missed' : 'planned');
    if (d >= from) out.set(d, { day: d, label, plan, changed: !!mark && (!!mark.workout_id || !!status), sessions: mine, mark });
    if (d < start) continue;
    // What today uses up. Days to come count as done, so the preview runs on.
    const used = done.length ? done.map((x) => x.workout_id) : label === 'planned' || (label === 'open' && d >= now) ? [mine[0]?.workout_id ?? plan ?? null] : [];
    for (const id of used) if (id) { take(id, mark?.workout_id === id); last = id; }
    if (!used.length) { if (q[0] === null) q.shift(); else if (status === 'skipped') { const id = mark?.workout_id ?? q.find(Boolean); if (id) take(id); } }
  }
  return out;
}
/** The first day from `day` on with a workout still to do. */
export const nextPlanned = (days: Map<string, DayInfo>, day: string) => [...days.values()].find((x) => x.day >= day && x.label === 'planned');
export const isTraining = (i?: DayInfo) => !!i && ['done', 'open', 'planned'].includes(i.label);
/** Changing the cycle starts a new chapter today and leaves the past alone. */
export function withCycle(cycles: CycleFrom[] | undefined, old: (string | null)[], cycle: (string | null)[], now: string): CycleFrom[] {
  const l = cycles?.length ? [...cycles] : old.some(Boolean) ? [{ from: '', cycle: old }] : [];
  if (!l.length) return [{ from: '', cycle }];
  if (l[l.length - 1].from === now) l.pop();
  if (l.length && JSON.stringify(l[l.length - 1].cycle) === JSON.stringify(cycle)) return l; // put back the way it was
  return [...l, { from: now, cycle }];
}
