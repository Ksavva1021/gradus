import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import type { Row, TableName } from './db';
import { Icon } from './icons';
import { applies, dayId, dayPlan, shift, type Days, type Habit, type HabitLog, type Meal, type MealLog } from './stats';
import { today, type Session } from './training';
import { type Ctx } from './ui';

const int = (s: string) => { const n = Math.round(parseFloat(s.replace(',', '.'))); return Number.isFinite(n) && n >= 0 ? Math.min(n, 9999) : null; };
const byPlace = (a: { position: number }, b: { position: number }) => a.position - b.position;
function useAll<T extends Row>(db: Ctx['db'], t: TableName, day?: string) {
  return useLiveQuery(async () => (await (day ? db.rows<T>(t).where('day').equals(day) : db.rows<T>(t)).toArray()).filter((x) => !x.deleted), [db, t, day]);
}

/** Meals and checklist for today, or yesterday if something was forgotten. */
export function Daily({ ctx, cycle, sessions }: { ctx: Ctx; cycle: (string | null)[]; sessions: Session[] }) {
  const { db, saved } = ctx, now = today(), [back, setBack] = useState(false), day = back ? shift(now, -1) : now;
  const meals = useAll<Meal>(db, 'meals'), logs = useAll<MealLog>(db, 'meal_logs', day), habits = useAll<Habit>(db, 'habits'), ticks = useAll<HabitLog>(db, 'habit_logs', day), every = useAll<MealLog>(db, 'meal_logs');
  const [forced, setForced] = useState<Record<string, boolean>>({});
  if (!meals || !logs || !habits || !ticks || !every) return null;
  const plan = dayPlan(day, cycle, sessions);
  // Once a meal from one menu is ticked, that menu stays for the day, on every device.
  const eaten = logs.map((l) => meals.find((m) => m.id === l.meal_id)?.days).find((x) => x === 'train' || x === 'rest');
  const train = forced[day] ?? (eaten ? eaten === 'train' : plan.train);
  const menu = meals.filter((m) => applies(m, { train, workoutId: null })).sort(byPlace), other = logs.filter((l) => !menu.some((m) => m.id === l.meal_id));
  const total = (k: 'kcal' | 'protein', l: { kcal: number | null; protein: number | null }[]) => l.reduce((t, x) => t + (x[k] ?? 0), 0);
  const list = habits.filter((h) => applies(h, { train: plan.train, workoutId: plan.workoutId })).sort(byPlace);
  const eat = async (m: Meal, on: boolean) => { await db.save('meal_logs', { id: await dayId(m.id, day), day, meal_id: m.id, name: m.name, kcal: m.kcal, protein: m.protein, deleted: !on }); saved(); };
  const tick = async (h: Habit, on: boolean) => { await db.save('habit_logs', { id: await dayId(h.id, day), day, habit_id: h.id, deleted: !on }); saved(); };
  const hasMenus = meals.some((m) => m.days !== 'all');
  return (
    <>
      <div className="head"><h2>{back ? 'Yesterday' : 'Food and checklist'}</h2><button className="quiet" onClick={() => setBack(!back)}>{back ? 'Back to today' : 'Yesterday'}</button></div>
      <div className="tiles"><Meter cls="kcal" name="Calories" have={total('kcal', logs)} goal={total('kcal', menu)} unit="" /><Meter cls="protein" name="Protein" have={total('protein', logs)} goal={total('protein', menu)} unit=" g" /></div>
      <section className="card"><h2>Meals</h2>
        {hasMenus && <div className="seg" role="group" aria-label="Menu">{[true, false].map((t) => <button key={String(t)} aria-pressed={t === train} onClick={() => setForced({ ...forced, [day]: t })}>{t ? 'Training day' : 'Rest day'}</button>)}</div>}
        {menu.map((m) => <Tick key={m.id} on={logs.some((l) => l.meal_id === m.id)} name={m.name} detail={m.detail} side={m.kcal != null ? `${m.kcal} kcal` : ''} side2={m.protein != null ? `${m.protein} g` : ''} set={(on) => eat(m, on)} />)}
        {other.map((l) => <Tick key={l.id} on name={l.name} side={l.kcal != null ? `${l.kcal} kcal` : ''} side2={l.protein != null ? `${l.protein} g` : ''} set={async () => { await db.remove('meal_logs', l.id); saved(); }} />)}
        <Extra past={every.filter((l) => !l.meal_id)} add={async (x) => { await db.save('meal_logs', { day, meal_id: null, ...x }); saved(); }} />
      </section>
      {list.length > 0 && <section className="card"><div className="head"><h2>Checklist</h2><span className="muted small">{list.filter((h) => ticks.some((t) => t.habit_id === h.id)).length} of {list.length}</span></div>
        {list.map((h) => <Tick key={h.id} on={ticks.some((t) => t.habit_id === h.id)} name={h.name} detail={h.detail} set={(on) => tick(h, on)} />)}</section>}
    </>
  );
}
const Meter = ({ cls, name, have, goal, unit }: { cls: string; name: string; have: number; goal: number; unit: string }) => (
  <div className={`tile ${cls}`}><span>{name}</span><b className="d">{have.toLocaleString('en-GB')}{unit}</b>{goal > 0 && <><span className="meter"><i style={{ width: `${Math.min(100, (have / goal) * 100)}%` }} /></span><span className="small">of {goal.toLocaleString('en-GB')}{unit}</span></>}</div>);
const Tick = ({ on, name, detail, side, side2, set }: { on: boolean; name: string; detail?: string | null; side?: string; side2?: string; set: (on: boolean) => void }) => (
  <button className="row tap tick" role="checkbox" aria-checked={on} onClick={() => set(!on)}><span className="check">{on && <Icon name="check" size={18} />}</span><div><b>{name}</b>{detail && <span className="muted small">{detail}</span>}</div>{side && <span className="side small"><b>{side}</b>{side2}</span>}</button>);

function Extra({ past, add }: { past: MealLog[]; add: (x: { name: string; kcal: number | null; protein: number | null }) => void }) {
  const [open, setOpen] = useState(false), [f, set] = useState({ name: '', kcal: '', protein: '' });
  const known = [...new Map([...past].sort((a, b) => a.updated_at.localeCompare(b.updated_at)).map((l) => [l.name, l])).values()].reverse().slice(0, 6);
  if (!open) return <button className="second" onClick={() => setOpen(true)}><Icon name="plus" size={18} />Add something else</button>;
  const go = (e: FormEvent) => { e.preventDefault(); if (!f.name.trim()) return; add({ name: f.name.trim(), kcal: int(f.kcal), protein: int(f.protein) }); set({ name: '', kcal: '', protein: '' }); setOpen(false); };
  return <form className="edit" onSubmit={go}>{known.length > 0 && <div className="chips">{known.map((k) => <button type="button" key={k.id} onClick={() => { add({ name: k.name, kcal: k.kcal, protein: k.protein }); setOpen(false); }}>{k.name}</button>)}</div>}
    <label>What was it?<input maxLength={80} value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></label><Numbers f={f} set={set} />
    <button className="primary" disabled={!f.name.trim()}>Add</button><button type="button" className="quiet" onClick={() => setOpen(false)}>Cancel</button></form>;
}
function Numbers<T extends { kcal: string; protein: string }>({ f, set }: { f: T; set: (f: T) => void }) {
  return <div className="two gap"><label>Calories<input inputMode="numeric" value={f.kcal} onChange={(e) => set({ ...f, kcal: e.target.value })} /></label><label>Protein, g<input inputMode="numeric" value={f.protein} onChange={(e) => set({ ...f, protein: e.target.value })} /></label></div>;
}

const DAYS: [Days, string][] = [['all', 'Every day'], ['train', 'Training days'], ['rest', 'Rest days']];
/** Plan tab: the two menus and the checklist share one simple editor. */
export function DailyPlan({ ctx }: { ctx: Ctx }) {
  const meals = useAll<Meal>(ctx.db, 'meals'), habits = useAll<Habit>(ctx.db, 'habits');
  if (!meals || !habits) return null;
  return <><Editor ctx={ctx} table="meals" title="Meals" add="Add a meal" list={meals} /><Editor ctx={ctx} table="habits" title="Daily checklist" add="Add to checklist" list={habits} /></>;
}
type Item = Meal | Habit;
function Editor({ ctx: { db, saved }, table, title, add, list }: { ctx: Ctx; table: 'meals' | 'habits'; title: string; add: string; list: Item[] }) {
  const [open, setOpen] = useState<string | null>(null), food = table === 'meals';
  const save = async (x: Item | null, f: Fields) => {
    await db.save(table, { ...(x ? { id: x.id } : { position: Math.max(-1, ...list.map((l) => l.position)) + 1, ...(food ? { slot: 'meal', weekdays: [] } : { except_workout: null }) }), name: f.name.trim(), detail: f.detail.trim() || null, days: f.days, ...(food ? { kcal: int(f.kcal), protein: int(f.protein) } : {}) });
    saved(); setOpen(null);
  };
  const del = async (x: Item) => { if (!confirm(`Remove ${x.name}? Days you already ticked stay.`)) return; await db.remove(table, x.id); saved(); setOpen(null); };
  const groups = DAYS.map(([k, t]) => [t, list.filter((x) => x.days === k).sort(byPlace)] as const).filter(([, l]) => l.length);
  return (
    <section className="card"><h2>{title}</h2>
      {!list.length && <p className="muted">{food ? 'None yet. Type the calories and protein once, then just tick it off.' : 'None yet. Steps, supplements, anything you do daily.'}</p>}
      {groups.map(([t, l]) => <div key={t}><p className="muted small group">{t}{food && `, ${l.reduce((n, x) => n + ((x as Meal).kcal ?? 0), 0).toLocaleString('en-GB')} kcal, ${l.reduce((n, x) => n + ((x as Meal).protein ?? 0), 0)} g protein`}</p>
        {l.map((x) => <div key={x.id}><button className="row tap" aria-expanded={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)}><div><b>{x.name}</b>{x.detail && <span className="muted small">{x.detail}</span>}</div>{food && <span className="side small"><b>{(x as Meal).kcal ?? '–'} kcal</b>{(x as Meal).protein ?? '–'} g</span>}<Icon name={open === x.id ? 'up' : 'down'} size={18} /></button>
          {open === x.id && <Form food={food} start={x} save={(f) => save(x, f)} del={() => del(x)} />}</div>)}</div>)}
      {open === 'new' ? <Form food={food} save={(f) => save(null, f)} cancel={() => setOpen(null)} /> : <button className="second" onClick={() => setOpen('new')}><Icon name="plus" size={18} />{add}</button>}
    </section>
  );
}
interface Fields { name: string; detail: string; days: Days; kcal: string; protein: string }
function Form({ food, start, save, del, cancel }: { food: boolean; start?: Item; save: (f: Fields) => void; del?: () => void; cancel?: () => void }) {
  const m = start as Meal | undefined, [f, set] = useState<Fields>({ name: m?.name ?? '', detail: m?.detail ?? '', days: m?.days ?? 'all', kcal: String(m?.kcal ?? ''), protein: String(m?.protein ?? '') });
  return <form className="edit" onSubmit={(e) => { e.preventDefault(); if (f.name.trim()) save(f); }}>
    <label>Name<input value={f.name} maxLength={80} onChange={(e) => set({ ...f, name: e.target.value })} /></label>
    <label>{food ? 'What’s in it' : 'Details'}<textarea rows={food ? 3 : 1} value={f.detail} maxLength={food ? 500 : 200} onChange={(e) => set({ ...f, detail: e.target.value })} /></label>
    {food && <Numbers f={f} set={set} />}
    <label>When<select value={f.days} onChange={(e) => set({ ...f, days: e.target.value as Days })}>{DAYS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
    <button className="primary" disabled={!f.name.trim()}>Save</button>{del && <button type="button" className="quiet" onClick={del}>Remove</button>}{cancel && <button type="button" className="quiet" onClick={cancel}>Cancel</button>}</form>;
}
