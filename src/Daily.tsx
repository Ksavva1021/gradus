import { useState } from 'react';
import type { DayInfo } from './schedule';
import { MacroCard, useEating } from './Food';
import { Icon } from './icons';
import { applies, dayId, dayPlan, shift, type Days, type Habit, type HabitLog } from './stats';
import { today } from './training';
import { useAll, type Ctx } from './ui';

const byPlace = (a: { position: number }, b: { position: number }) => a.position - b.position;
/** How the food is going, on Today. */
export function FoodToday({ ctx, toFood }: { ctx: Ctx; toFood: () => void }) {
  const e = useEating(ctx, today()); if (!e) return null;
  return <><div className="head"><h2>Food</h2><button className="quiet" onClick={toFood}>Log food</button></div><MacroCard total={e.total} target={e.target} open={toFood} /></>;
}
/** "2/3", or nothing when there is no checklist today. */
export function useChecklistCount({ db }: Ctx, info?: DayInfo) {
  const habits = useAll<Habit>(db, 'habits'), ticks = useAll<HabitLog>(db, 'habit_logs', today()), list = habits?.filter((h) => applies(h, dayPlan(info))) ?? [];
  return list.length && ticks ? `${list.filter((h) => ticks.some((t) => t.habit_id === h.id)).length}/${list.length}` : undefined;
}
/** Today's checklist, with yesterday's for anything forgotten. Changing it happens right here too. */
export function HabitsToday({ ctx, days }: { ctx: Ctx; days: Map<string, DayInfo> }) {
  const { db, saved } = ctx, now = today(), [back, setBack] = useState(false), [change, setChange] = useState(false), day = back ? shift(now, -1) : now, habits = useAll<Habit>(db, 'habits'), ticks = useAll<HabitLog>(db, 'habit_logs', day);
  if (!habits || !ticks) return null;
  const list = habits.filter((h) => applies(h, dayPlan(days.get(day)))).sort(byPlace), on = (h: Habit) => ticks.some((t) => t.habit_id === h.id);
  const tick = async (h: Habit, yes: boolean) => { await db.save('habit_logs', { id: await dayId(h.id, day), day, habit_id: h.id, deleted: !yes }); saved(); };
  return <div className="cols"><div>
    {habits.length > 0 && <section className="card"><div className="head"><h2>{back ? 'Yesterday’s checklist' : 'Checklist'}</h2><button className="quiet" onClick={() => setBack(!back)}>{back ? 'Today' : 'Yesterday'}</button></div><span className="muted small">{list.filter(on).length} of {list.length} done</span>{list.map((h) => <Tick key={h.id} on={on(h)} name={h.name} detail={h.detail} set={(y) => tick(h, y)} />)}<button className="second" aria-expanded={change} onClick={() => setChange(!change)}>{change ? 'Done' : 'Change the checklist'}</button></section>}</div><div>{(change || !habits.length) && <Checklist ctx={ctx} />}</div></div>;
}
const Tick = ({ on, name, detail, set }: { on: boolean; name: string; detail?: string | null; set: (on: boolean) => void }) => (
  <button className="row tap tick" role="checkbox" aria-checked={on} onClick={() => set(!on)}><span className="check">{on && <Icon name="check" size={18} />}</span><div><b>{name}</b>{detail && <span className="muted small">{detail}</span>}</div></button>);

const DAYS: [Days, string][] = [['all', 'Every day'], ['train', 'Training days'], ['rest', 'Rest days']];
export function Checklist({ ctx: { db, saved } }: { ctx: Ctx }) {
  const list = useAll<Habit>(db, 'habits'), [open, setOpen] = useState<string | null>(null); if (!list) return null;
  const save = async (x: Habit | null, f: Fields) => { await db.save('habits', { ...(x ? { id: x.id } : { position: Math.max(-1, ...list.map((l) => l.position)) + 1, except_workout: null }), name: f.name.trim(), detail: f.detail.trim() || null, days: f.days }); saved(); setOpen(null); };
  const del = async (x: Habit) => { if (!confirm(`Remove ${x.name}? Days you already ticked stay.`)) return; await db.remove('habits', x.id); saved(); setOpen(null); };
  const groups = DAYS.map(([k, t]) => [t, list.filter((x) => x.days === k).sort(byPlace)] as const).filter(([, l]) => l.length);
  return <section className="card"><h2>Daily checklist</h2>{!list.length && <p className="muted">None yet. Supplements, stretching, anything you do daily.</p>}
    {groups.map(([t, l]) => <div key={t}><p className="muted small group">{t}</p>{l.map((x) => <div key={x.id}><button className="row tap" aria-expanded={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)}><div><b>{x.name}</b>{x.detail && <span className="muted small">{x.detail}</span>}</div><Icon name={open === x.id ? 'up' : 'down'} size={18} /></button>{open === x.id && <Form start={x} save={(f) => save(x, f)} del={() => del(x)} />}</div>)}</div>)}
    {open === 'new' ? <Form save={(f) => save(null, f)} cancel={() => setOpen(null)} /> : <button className="second" onClick={() => setOpen('new')}><Icon name="plus" size={18} />Add to checklist</button>}</section>;
}
interface Fields { name: string; detail: string; days: Days }
function Form({ start, save, del, cancel }: { start?: Habit; save: (f: Fields) => void; del?: () => void; cancel?: () => void }) {
  const [f, set] = useState<Fields>({ name: start?.name ?? '', detail: start?.detail ?? '', days: start?.days ?? 'all' });
  return <form className="edit" onSubmit={(e) => { e.preventDefault(); if (f.name.trim()) save(f); }}><label>Name<input value={f.name} maxLength={80} onChange={(e) => set({ ...f, name: e.target.value })} /></label><label>Details<input value={f.detail} maxLength={200} onChange={(e) => set({ ...f, detail: e.target.value })} /></label>
    <label>When<select value={f.days} onChange={(e) => set({ ...f, days: e.target.value as Days })}>{DAYS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label><button className="primary" disabled={!f.name.trim()}>Save</button>{del && <button type="button" className="quiet" onClick={del}>Remove</button>}{cancel && <button type="button" className="quiet" onClick={cancel}>Cancel</button>}</form>;
}
