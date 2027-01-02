import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import type { Exercise, GradusDB, Kind, Row, TableName, Unit } from './db';
import { Icon } from './icons';
import { QUOTES } from './quotes';
import { withCycle } from './schedule';
import { SET_NAME, today, type PlanSet, type Session, type Settings, type Workout } from './training';
import hero1 from './img/hero1.jpg'; import hero2 from './img/hero2.jpg'; import hero3 from './img/hero3.jpg'; import hero4 from './img/hero4.jpg'; import hero5 from './img/hero5.jpg';

export interface Ctx { db: GradusDB; uid: string; saved: () => void; go: (v: View) => void; back: () => void }
/** What is open on top of the tabs. Kept in the browser history, so the back gesture works and a reload returns to the same set. */
export interface View { session?: string; exercise?: string; done?: boolean; workout?: string; activity?: string; day?: string; metric?: string; food?: string; slot?: string; log?: string }
const same = (a: View, b: View) => JSON.stringify(a) === JSON.stringify(b);
export function useView() {
  const [view, set] = useState<View>(() => history.state?.view ?? {});
  useEffect(() => { const f = (e: PopStateEvent) => set(e.state?.view ?? {}); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, []);
  useEffect(() => { void scrollTo(0, 0); }, [view]);
  const go = (v: View, replace = false) => { if (!same(v, view)) history[replace ? 'replaceState' : 'pushState']({ view: v }, ''); set(v); };
  return [view, go] as const;
}

export const KINDS: [Kind, string, string][] = [
  ['weight', 'Weights', 'kg or lb'], ['level', 'Machine', 'numbered levels'], ['body', 'Bodyweight', 'reps'], ['cardio', 'Cardio', 'time and distance'],
];
export const HEROES = [hero2, hero1, hero3, hero4, hero5];
export const heroFor = (w?: { position: number } | null) => HEROES[(w?.position ?? 0) % HEROES.length];
export const Badge = ({ kind }: { kind: Kind }) => <span className={`badge ${kind}`}><Icon name={kind} /></span>;

const live = <T extends { deleted: boolean }>(l: T[]) => l.filter((x) => !x.deleted);
export const useExercises = (db: GradusDB) => useLiveQuery(async () => live(await db.rows<Exercise>('exercises').toArray()).sort((a, b) => a.name.localeCompare(b.name)), [db]);
export const useWorkouts = (db: GradusDB) => useLiveQuery(async () => live(await db.rows<Workout>('workouts').toArray()).sort((a, b) => a.position - b.position), [db]);
export const useSessions = (db: GradusDB) => useLiveQuery(async () => live(await db.rows<Session>('sessions').toArray()), [db]);
/** Everything in a table that isn't deleted, kept up to date. */
export function useAll<T extends Row>(db: GradusDB, t: TableName, day?: string) {
  return useLiveQuery(async () => live(await (day ? db.rows<T>(t).where('day').equals(day) : db.rows<T>(t)).toArray()), [db, t, day]);
}
export function useSettings({ db, uid, saved }: Pick<Ctx, 'db' | 'uid' | 'saved'>) {
  // One settings row per person, with the person's own id, so two devices can't create two of them.
  const s = useLiveQuery(async () => (await db.rows<Settings>('settings').get(uid)) ?? null, [db, uid]);
  return { ready: s !== undefined, unit: (s?.unit ?? 'kg') as Unit, cycle: s?.cycle ?? [], cycles: s?.cycles?.length ? s.cycles : [{ from: '', cycle: s?.cycle ?? [] }], targets: s?.targets ?? {}, nutrition: s?.nutrition ?? {}, slots: s?.slots ?? [], height: s?.height_cm != null ? Number(s.height_cm) : null,
    set: async (p: Partial<Settings>) => { await db.save('settings', { unit: 'kg', cycle: [], ...s, ...p, ...(p.cycle ? { cycles: withCycle(s?.cycles, s?.cycle ?? [], p.cycle, today()) } : {}), id: uid }); saved(); } };
}

/** "1 top set 6–10, 1 back-off 12–15" */
export function summary(sets: PlanSet[], kind: Kind = 'weight') {
  const out: { s: PlanSet; n: number }[] = [];
  for (const s of sets) { const l = out[out.length - 1]; if (l && l.s.t === s.t && l.s.lo === s.lo && l.s.hi === s.hi) l.n++; else out.push({ s, n: 1 }); }
  return out.map(({ s, n }) => `${n} ${kind === 'cardio' ? (n > 1 ? 'rounds' : 'round') : SET_NAME[s.t].toLowerCase()}${kind !== 'cardio' && n > 1 ? 's' : ''}, ${range(s)}${kind === 'cardio' ? ' min' : ''}`).join(' + ');
}
export const range = (s: PlanSet) => (s.lo === s.hi ? `${s.lo}` : `${s.lo}\u2060–\u2060${s.hi}`);

export function Quote() {
  const [i, setI] = useState(() => Math.floor(Math.random() * QUOTES.length));
  const [q, who, role] = QUOTES[i];
  return (
    <section className="quote"><p className="d">{q}</p><div><span><b>{who}</b><span className="small">{role}</span></span>
      <button aria-label="Another quote" onClick={() => setI((i + 1 + Math.floor(Math.random() * (QUOTES.length - 1))) % QUOTES.length)}><Icon name="shuffle" /></button></div></section>
  );
}
export const Hero = ({ img, title, tags, children, small }: { img: string; title: string; tags?: string[]; children?: React.ReactNode; small?: boolean }) => (
  <section className={`hero${small ? ' low' : ''}`} style={{ backgroundImage: `linear-gradient(180deg,#0E101326 15%,#0E1013e6 88%),url(${img})` }}>
    {!!tags?.length && <div className="tags">{tags.map((t) => <span className="tag" key={t}>{t}</span>)}</div>}
    <h1>{title}</h1>{children}
  </section>
);
export const Bar = ({ title, sub, onBack, children }: { title: string; sub?: string; onBack: () => void; children?: React.ReactNode }) => (
  <header className="bar"><button className="round" aria-label="Back" onClick={onBack}><Icon name="back" /></button><div><b>{title}</b>{sub && <span className="muted small" role="status">{sub}</span>}</div>{children ?? <span className="round" style={{ background: 'none' }} />}</header>
);
