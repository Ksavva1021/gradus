import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Exercise, GradusDB, Kind, Row, TableName, Unit } from './db';
import { Icon } from './icons';
import { QUOTES } from './quotes';
import { withCycle } from './schedule';
import { SET_NAME, today, type PlanSet, type Session, type Settings, type Workout } from './training';
import hero1 from './img/hero1.jpg'; import hero2 from './img/hero2.jpg'; import hero3 from './img/hero3.jpg'; import hero4 from './img/hero4.jpg'; import hero5 from './img/hero5.jpg';

export interface Ctx { db: GradusDB; uid: string; saved: () => void; go: (v: View, replace?: boolean) => void; back: (steps?: number) => void }
/** The tab, and what is open on top of it. `step` is a page inside that, like the amount of a food. Kept in the browser history, so the back gesture works and a reload returns to the same set. */
export interface View { tab?: string; step?: string; session?: string; exercise?: string; done?: boolean; workout?: string; activity?: string; day?: string; metric?: string; food?: string; slot?: string; log?: string }
const same = (a: View, b: View) => JSON.stringify(a) === JSON.stringify(b);
export function useView() {
  const [view, set] = useState<View>(() => history.state?.view ?? {}), cur = useRef(view), y = useRef(0), moving = useRef(-1e4), toTop = useRef(false);
  cur.current = view;
  useEffect(() => {
    history.scrollRestoration = 'manual';
    const pop = (e: PopStateEvent) => { moving.current = -1e4; y.current = toTop.current ? 0 : e.state?.y ?? 0; toTop.current = false; changed = performance.now(); set(e.state?.view ?? {}); };
    addEventListener('popstate', pop); document.addEventListener('click', onlyOnce, true);
    return () => { removeEventListener('popstate', pop); document.removeEventListener('click', onlyOnce, true); };
  }, []);
  // Going back returns to the same place on the page. The content may need a moment to load before the page is long enough.
  useLayoutEffect(() => {
    const to = y.current, end = performance.now() + 700; y.current = 0; let id = 0;
    const put = () => { scrollTo(0, to); if (to && scrollY < to - 2 && performance.now() < end) id = requestAnimationFrame(put); };
    put(); return () => cancelAnimationFrame(id);
  }, [view]);
  /** Opens something on the current tab. go({}) closes whatever is open. */
  const go = (v: View, replace = false) => {
    const next = { ...v, tab: v.tab ?? cur.current.tab }; changed = performance.now();
    if (same(next, cur.current)) return void scrollTo(0, 0);
    if (!replace) history.replaceState({ ...history.state, view: cur.current, y: scrollY }, '');
    const home = replace ? history.state?.home : !isOpen(cur.current) && !isOpen(next) && (cur.current.tab ?? 'Today') === 'Today';
    history[replace ? 'replaceState' : 'pushState']({ view: next, home }, ''); cur.current = next; set(next);
  };
  const back = (steps = 1) => {
    if (performance.now() - moving.current < 1000) return; // a second tap would leave the app
    if (!history.state?.view) return go({});
    moving.current = performance.now(); changed = performance.now(); history.go(-steps);
  };
  /** Back on the phone goes from any tab to Today, and only then out of the app. */
  const show = (tab: string) => {
    const now = cur.current.tab ?? 'Today'; if (tab === now) return void scrollTo(0, 0);
    if (tab === 'Today' && history.state?.home) { toTop.current = true; history.back(); } else go({ tab }, now !== 'Today');
  };
  return { view, go, back, show };
}
/** Is anything open on top of the tabs? */
export const isOpen = ({ tab: _, ...v }: View) => Object.values(v).some((x) => x !== undefined);
let changed = -1e4, tap = { at: -1e4, x: 0, y: 0 };
/** The second half of a double tap shouldn't press whatever the next screen has in the same spot. */
function onlyOnce(e: MouseEvent) {
  if (!e.isTrusted || !e.detail) return; // keyboards and scripts
  const at = performance.now(), again = at - tap.at < 300 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 30 && changed >= tap.at;
  if (again) { e.preventDefault(); e.stopImmediatePropagation(); } else tap = { at, x: e.clientX, y: e.clientY };
}
/** Runs one save at a time. A double tap, or a tap while the first is still saving, counts once. */
export function useOnce(rest = 500) {
  const busy = useRef(false);
  return async (f: () => unknown) => { if (busy.current) return; busy.current = true; try { await f(); } finally { if (rest) setTimeout(() => { busy.current = false; }, rest); else busy.current = false; } };
}
/** A text box that saves by itself: when you leave it, press Enter, or close the screen. */
export function Field({ value, save, lines, need, ...rest }: { value: string; save: (v: string) => unknown; lines?: number; need?: boolean; maxLength: number; placeholder?: string; 'aria-label'?: string }) {
  const [v, set] = useState(value), now = useRef(v), kept = useRef(value), box = useRef<HTMLInputElement & HTMLTextAreaElement>(null), put = useRef(save);
  now.current = v; put.current = save;
  const keep = () => { const n = now.current.trim(); if (n === kept.current.trim()) return; if (!n && need) return set(kept.current); kept.current = n; void put.current(n); };
  useEffect(() => { if (value !== kept.current && document.activeElement !== box.current) { kept.current = value; set(value); } }, [value]);
  useEffect(() => { const f = () => keep(); addEventListener('pagehide', f); return () => { removeEventListener('pagehide', f); f(); }; }, []);
  const p = { ...rest, ref: box, value: v, onBlur: keep, onChange: (e: { target: { value: string } }) => set(e.target.value) };
  return lines ? <textarea {...p} rows={lines} /> : <input {...p} enterKeyHint="done" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />;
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
    /** Only what changed is saved. Pass a function to build on what is stored at that moment. */
    set: async (p: Partial<Settings> | ((now: Partial<Settings>) => Partial<Settings>)) => {
      await db.change<Settings>('settings', uid, (now) => { const x = typeof p === 'function' ? p(now ?? {}) : p; return { ...x, ...(x.cycle ? { cycles: withCycle(now?.cycles, now?.cycle ?? [], x.cycle, today()) } : {}) }; });
      saved();
    } };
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
