import { useEffect, useRef, useState, type FormEvent } from 'react';
import { sb } from './auth';
import { lookUp } from './barcode';
import { latest, type Reading } from './body';
import { useDays } from './Calendar';
import { check, DEFAULT_SLOTS, isNumbered, portion, relabel, sameFood, search, sumUp, type Food, type FoodFacts, type Slot } from './food';
import { Icon } from './icons';
import { advise, kcalOf, type Nutrition, type Target } from './nutrition';
import { Scanner } from './Scanner';
import { useLiveQuery } from 'dexie-react-hooks';
import { addDays } from './schedule';
import { applies, dayId, dayPlan, weekOf, type Days, type Meal, type MealLog } from './stats';
import { styleOf } from './styles';
import { num, ODD, odd, oddBig, today } from './training';
import { Bar, Field, MacroRing, Pills, useAll, useOnce, useSettings, type Ctx } from './ui';

const g = (x: number) => `${Math.round(x)} g`, n0 = (x: number) => Math.round(x).toLocaleString('en-GB');
const byPlace = (a: { position: number }, b: { position: number }) => a.position - b.position;
const plainNum = (f: Food): Food => ({ ...f, kcal: Number(f.kcal), protein: Number(f.protein), carbs: Number(f.carbs), fat: Number(f.fat), fibre: f.fibre == null ? null : Number(f.fibre), serving: f.serving == null ? null : Number(f.serving) });
const facts = (k: { kcal: number; protein: number; carbs: number; fat: number }) => `${n0(k.kcal)} kcal, ${Math.round(k.protein)} g protein, ${Math.round(k.carbs)} g carbs, ${Math.round(k.fat)} g fat`;

/** Average of the last week of weigh-ins, so targets don't jump with one heavy dinner. */
export function usualWeight(r: Reading[]) { const l = latest(r, 'weight'); if (!l) return null; const from = addDays(l.day, -6), w = r.filter((x) => x.metric === 'weight' && x.day >= from); return Math.round((w.reduce((t, x) => t + Number(x.value), 0) / w.length) * 10) / 10; }
export const ageOf = (born?: number) => (born ? Number(today().slice(0, 4)) - born : 0);
export function adviceFor(n: Nutrition, kg: number | null, cm: number | null) { return n.goal && n.sex && n.born && n.activity && kg && cm ? advise({ goal: n.goal, pace: n.pace ?? 0, sex: n.sex, age: ageOf(n.born), cm, kg, activity: n.activity, measured: n.measured, style: n.style, split: n.split }) : null; }
export function targetFor(n: Nutrition, meals: Meal[], train: boolean, kg: number | null, cm: number | null): Target | null {
  const menu = meals.filter((m) => applies(m, { train, workoutId: null })), mode = n.mode ?? (menu.length > 2 ? 'plan' : null); // one or two saved meals aren't a day's plan
  if (mode === 'manual' && n.train) { const m = train ? n.train : n.rest ?? n.train; return { ...m, kcal: kcalOf(m) }; }
  if (mode === 'auto') return adviceFor(n, kg, cm)?.target ?? null;
  const s = sumUp(menu); return mode === 'plan' && s.kcal ? s : null;
}
const KEY = 'gradus-menu:';
/** Everything about eating on one day: the menu, what was eaten and the target. */
export function useEating(ctx: Ctx, day: string) {
  const d = useDays(ctx, day, day), meals = useAll<Meal>(ctx.db, 'meals'), logs = useAll<MealLog>(ctx.db, 'meal_logs', day), read = useAll<Reading>(ctx.db, 'readings');
  const [, bump] = useState(0); if (!d || !meals || !logs || !read) return null;
  let forced: string | null = null; try { forced = localStorage.getItem(KEY + day); } catch { /* falls back to the calendar */ }
  // Once a meal from one menu is ticked, that menu stays for the day, on every device.
  const eaten = logs.map((l) => meals.find((m) => m.id === l.meal_id)?.days).find((x) => x === 'train' || x === 'rest');
  const train = eaten ? eaten === 'train' : forced ? forced === 'train' : dayPlan(d.days.get(day)).train, { nutrition, slots, height } = d.settings;
  return { train, locked: !!eaten, setTrain: (t: boolean) => { try { localStorage.setItem(KEY + day, t ? 'train' : 'rest'); } catch { /* this screen only */ } bump((x) => x + 1); }, meals, logs, nutrition, slots: slots.length ? slots : DEFAULT_SLOTS,
    menu: meals.filter((m) => applies(m, { train, workoutId: null })).sort(byPlace), total: sumUp(logs), target: targetFor(nutrition, meals, train, usualWeight(read), height) };
}

export function MacroCard({ total, target, open }: { total: Target; target: Target | null; open?: () => void }) {
  const left = target ? target.kcal - total.kcal : 0, r = 46, c = 2 * Math.PI * r, part = target ? Math.min(1, total.kcal / target.kcal) : 0;
  const body = <><span className="bigring"><svg width="116" height="116" viewBox="0 0 116 116" aria-hidden><circle cx="58" cy="58" r={r} fill="none" stroke="#ffffff1c" strokeWidth="11" />{part > 0 && <circle cx="58" cy="58" r={r} fill="none" stroke="#3FE0B5" strokeWidth="11" strokeLinecap="round" strokeDasharray={`${c * part} ${c}`} transform="rotate(-90 58 58)" />}</svg><span><b className="d">{n0(target ? Math.abs(left) : total.kcal)}</b><span className="small">{target ? (left >= 0 ? 'kcal left' : 'kcal over') : 'kcal'}</span></span></span>
    <span className="bars">{([['Protein', 'protein', '#FFC44A'], ['Carbs', 'carbs', '#6FC3FF'], ['Fat', 'fat', '#B79BFF']] as const).map(([t, k, col]) => <span key={k}><span><b>{t}</b><span className="muted">{Math.round(total[k])}{target ? ` / ${g(target[k])}` : ' g'}</span></span><span className="meter"><i style={{ width: `${target?.[k] ? Math.min(100, (total[k] / target[k]) * 100) : 0}%`, background: col }} /></span></span>)}</span></>;
  return open ? <button className="card macro" onClick={open} aria-label={`Food: ${n0(total.kcal)}${target ? ` of ${n0(target.kcal)}` : ''} kcal`}>{body}</button> : <section className="card macro">{body}</section>;
}

const MODE = { plan: 'your meal plan', auto: 'your goal', manual: 'your own macros' };
const PARTS = [['Diary', 'diary'], ['Meal plan', 'food'], ['My foods', 'apple'], ['Target', 'target']] as const;
export type FoodPart = (typeof PARTS)[number][0];
export function FoodPage({ ctx, at, pick }: { ctx: Ctx; at: FoodPart; pick: (p: FoodPart) => void }) {
  const [day, setDay] = useState(today);
  return <><Pills label="Food" items={PARTS} at={at} pick={pick} />{at === 'Diary' ? <Diary ctx={ctx} day={day} setDay={setDay} /> : at === 'Meal plan' ? <MealPlan ctx={ctx} inside /> : at === 'My foods' ? <MyFoods ctx={ctx} inside /> : <TargetPage ctx={ctx} />}</>;
}
/** The target on its own: what it is, where it comes from and how to change it. */
function TargetPage({ ctx }: { ctx: Ctx }) {
  const e = useEating(ctx, today()), { go } = ctx; if (!e) return null;
  const mode = e.nutrition.mode ?? (e.meals.length ? 'plan' : null), style = styleOf(e.nutrition.style ?? 'fit'), two = (mode === 'manual' && !!e.nutrition.rest) || (mode !== 'auto' && e.meals.some((m) => m.days !== 'all'));
  return <div className="cols"><div>
    {e.target ? <section className="card"><div><h2>{two ? (e.train ? 'Training days' : 'Rest days') : 'Every day'}</h2><p className="muted small">From {mode ? MODE[mode] : 'your plan'}</p></div><MacroRing t={e.target} />{two && <div className="seg" role="group" aria-label="Kind of day">{[true, false].map((t) => <button key={String(t)} disabled={e.locked && t !== e.train} aria-pressed={t === e.train} onClick={() => e.setTrain(t)}>{t ? 'Training day' : 'Rest day'}</button>)}</div>}
      <button className="primary" onClick={() => go({ food: 'targets' })}>Change my target</button></section> : <NoTarget ctx={ctx} />}
  </div><div>
    {mode === 'auto' && <button className="card link" onClick={() => go({ food: 'targets' })}><div><h2>How it’s worked out</h2><p className="muted small">Every step of the sum, with its source.</p></div><Icon name="list" size={26} /></button>}
    <button className="card link" onClick={() => go({ food: 'styles' })}><div><h2>Eating styles explained</h2><p className="muted small">{mode === 'auto' && style ? `You follow ${style.name}. ` : ''}What the research says about each one.</p></div><Icon name="leaf" size={26} /></button>
  </div></div>;
}
const NoTarget = ({ ctx }: { ctx: Ctx }) => <section className="card"><h2>Set your target</h2><p className="muted">Answer a few questions and Gradus suggests calories and macros, showing every step. Or type your own.</p><button className="primary" onClick={() => ctx.go({ food: 'targets' })}>Set my target</button></section>;
/** The week around the day you're looking at. A ring means something was logged. */
function DayRow({ ctx, day, pick }: { ctx: Ctx; day: string; pick: (d: string) => void }) {
  const mon = weekOf(day), last = addDays(today(), 1), logs = useLiveQuery(async () => (await ctx.db.rows<MealLog>('meal_logs').where('day').between(mon, addDays(mon, 6), true, true).toArray()).filter((l) => !l.deleted), [ctx.db, mon]);
  return <div className="daysrow" role="group" aria-label="Week">{Array.from({ length: 7 }, (_, i) => addDays(mon, i)).map((d) => { const at = new Date(`${d}T12:00:00Z`), kcal = logs?.filter((l) => l.day === d).reduce((t, l) => t + Number(l.kcal ?? 0), 0) ?? 0, say = (o: Intl.DateTimeFormatOptions) => at.toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
    return <button key={d} disabled={d > last} aria-pressed={d === day} className={kcal ? 'has' : ''} aria-label={`${say({ weekday: 'long', day: 'numeric', month: 'long' })}${kcal ? `, ${n0(kcal)} kcal` : ''}`} onClick={() => pick(d)}>{say({ weekday: 'short' })}<i>{Number(d.slice(8))}</i></button>; })}</div>;
}
function Diary({ ctx, day, setDay }: { ctx: Ctx; day: string; setDay: (d: string) => void }) {
  const { db, saved, go } = ctx, now = today(), e = useEating(ctx, day), before = useAll<MealLog>(db, 'meal_logs', addDays(day, -1)), review = useReviews(), once = useOnce();
  if (!e || !before) return null;
  const eat = async (m: Meal, on: boolean) => { await db.save('meal_logs', { id: await dayId(m.id, day), day, meal_id: m.id, slot: m.slot, name: m.name, kcal: m.kcal, protein: m.protein, carbs: m.carbs ?? null, fat: m.fat ?? null, food_id: null, amount: null, unit: null, deleted: !on }); saved(); };
  const ids = new Set(e.slots.map((s) => s.id)), loose = e.menu.filter((m) => !ids.has(m.slot)), stray = e.logs.filter((l) => !e.menu.some((m) => m.id === l.meal_id) && !ids.has(l.slot ?? ''));
  const shown = e.slots.filter((s) => !s.when || s.when === (e.train ? 'train' : 'rest') || e.logs.some((l) => l.slot === s.id) || e.menu.some((m) => m.slot === s.id));
  const copy = (slot: string) => once(async () => { for (const l of before.filter((x) => x.slot === slot && !x.meal_id).sort((a, b) => a.updated_at.localeCompare(b.updated_at))) await db.save('meal_logs', { day, meal_id: null, slot, name: l.name, kcal: l.kcal, protein: l.protein, carbs: l.carbs, fat: l.fat, food_id: l.food_id, amount: l.amount, unit: l.unit }); saved(); });
  const keep = (s: Slot, l: MealLog[]) => once(async () => { const t = sumUp(l); const m = await db.save('meals', { name: l.length === 1 ? l[0].name : `${s.name}: ${l[0].name} and more`.slice(0, 80), detail: l.map((x) => `${x.amount ? `${x.amount} ${x.unit ?? 'g'} ` : ''}${x.name}`).join(', ').slice(0, 500), slot: s.id, weekdays: [], days: s.when ?? 'all', ...t, position: Math.max(-1, ...e.meals.map((x) => x.position)) + 1 });
    // The new planned meal takes the place of the single foods, so today isn't counted twice.
    for (const x of l) await db.remove('meal_logs', x.id); await eat(m as unknown as Meal, true); });
  const row = (l: MealLog) => <button className="row tap slim" key={l.id} onClick={() => go({ food: 'add', slot: l.slot ?? '', day, log: l.id })}><div><b>{l.name}</b><span className="muted small">{[l.amount && `${l.amount} ${l.unit ?? 'g'}`, l.protein != null && `${Math.round(l.protein)} g protein`].filter(Boolean).join(', ')}</span></div><span className="side small"><b>{l.kcal != null ? `${n0(l.kcal)} kcal` : ''}</b></span></button>;
  const plan = (m: Meal, s?: Slot) => { const log = e.logs.find((l) => l.meal_id === m.id), on = !!log, { kcal, protein } = log ?? m, t = s && (m.name === s.name || /^[,:]/.test(m.name.slice(s.name.length))) && m.name.startsWith(s.name) ? m.name.slice(s.name.length).replace(/^[,:\s]+/, '') : m.name; return <button key={m.id} className="row tap tick" role="checkbox" aria-checked={on} aria-label={m.name} onClick={() => eat(m, !on)}><span className="check">{on && <Icon name="check" size={18} />}</span><div>{t && <b>{t[0].toUpperCase() + t.slice(1)}</b>}{m.detail && <span className={t ? 'muted small' : 'small'}>{m.detail}</span>}</div><span className="side small"><b>{kcal != null ? `${n0(kcal)} kcal` : ''}</b>{protein != null ? `${Math.round(protein)} g` : ''}</span></button>; };
  const say = day === now ? 'Today' : day === addDays(now, -1) ? 'Yesterday' : new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
  return (
    <div className="cols foodcols"><div>
      <div className="daybar"><button className="round" aria-label="Day before" onClick={() => setDay(addDays(day, -1))}><Icon name="back" /></button><b>{say}</b><button className="round flip" aria-label="Day after" disabled={day >= addDays(now, 1)} onClick={() => setDay(addDays(day, 1))}><Icon name="back" /></button></div>
      <DayRow ctx={ctx} day={day} pick={setDay} />
      <MacroCard total={e.total} target={e.target} />
      {!e.target && <NoTarget ctx={ctx} />}
      {review.list && review.list.length > 0 && <button className="card link" onClick={() => go({ food: 'review' })}><div><b>{review.list.length} {review.list.length === 1 ? 'food' : 'foods'} to review</b><p className="muted small">Sent in for the shared list.</p></div><Icon name="check" size={24} /></button>}
    </div><div>
      {e.meals.some((m) => m.days !== 'all') && <div className="seg big" role="group" aria-label="Menu">{[true, false].map((t) => <button key={String(t)} disabled={e.locked && t !== e.train} aria-pressed={t === e.train} onClick={() => e.setTrain(t)}>{t ? 'Training day' : 'Rest day'}</button>)}</div>}
      {loose.length > 0 && <section className="card"><h2>Planned meals</h2>{loose.map((m) => plan(m))}</section>}
      {shown.map((s) => { const planned = e.menu.filter((m) => m.slot === s.id), mine = e.logs.filter((l) => l.slot === s.id && !planned.some((m) => m.id === l.meal_id)).sort((a, b) => a.updated_at.localeCompare(b.updated_at)), t = sumUp(e.logs.filter((l) => l.slot === s.id)), old = before.filter((l) => l.slot === s.id && !l.meal_id); return (
        <section className="card slot" key={s.id}><div className="head"><h2>{s.name}</h2>{t.kcal > 0 && <span className="muted small">{n0(t.kcal)} kcal</span>}</div>
          {planned.map((m) => plan(m, s))}{mine.map(row)}
          <div className="acts"><button className="quiet" aria-label={`Add food to ${s.name}`} onClick={() => go({ food: 'add', slot: s.id, day })}><Icon name="plus" size={18} />Add food</button>
            {!mine.length && !e.logs.some((l) => l.slot === s.id) && old.length > 0 && <button className="quiet" onClick={() => copy(s.id)}>Same as the day before</button>}{mine.length > 0 && mine.every((l) => !l.meal_id) && <button className="quiet" onClick={() => keep(s, mine)}>Save to meal plan</button>}</div></section>); })}
      {stray.length > 0 && <section className="card slot"><h2>Other</h2>{stray.map(row)}</section>}
      <button className="quiet" onClick={() => go({ food: 'slots' })}>Change breakfast, lunch, dinner…</button>
    </div></div>);
}

/** Search, pick an amount, done. Also edits something already logged. */
export function AddFood({ ctx, slot, day, log, step }: { ctx: Ctx; slot: string; day: string; log?: string; step?: string }) {
  const { db, saved, back, go } = ctx, mine = useAll<Food>(db, 'foods'), shared = useAll<Food>(db, 'shared_foods'), logs = useAll<MealLog>(db, 'meal_logs'), s = useSettings(ctx);
  const [q, setQ] = useState(''), [from, setFrom] = useState<'all' | 'mine'>('all'), [pick, choose] = useState<Food | null>(null), [quick, setQuick] = useState(false), [added, setAdded] = useState(''), [looking, setLooking] = useState(false), [draft, write] = useState<{ facts: Partial<FoodFacts> & { barcode?: string | null }; off: boolean; note: string } | null>(null), once = useOnce(), at = useRef(step), typed = useRef<Partial<MealLog>>({}); at.current = step;
  // Each page inside is a step in the history, so Back goes one page back instead of closing everything.
  const open = (to: string) => go({ food: 'add', slot, day, log, step: to }, !!step), setPick = (f: Food) => { choose(f); open('amount'); }, setDraft = (d: NonNullable<typeof draft>) => { write(d); open('check'); };
  // Reopened in the middle, for example after a reload: the picked food is gone, so go back to the list.
  useEffect(() => { if ((step === 'amount' && !pick) || (step === 'check' && !draft)) back(); }, []);
  if (!mine || !shared || !logs || !s.ready) return null;
  const old = log ? logs.find((l) => l.id === log) : undefined, slots = s.slots.length ? s.slots : DEFAULT_SLOTS, name = slots.find((x) => x.id === slot)?.name ?? 'Food', every = [...mine, ...shared].map(plainNum), twice = new Set(shared.filter((x) => mine.some((m) => m.share === 'approved' && sameFood(m, x))).map((x) => x.id));
  const save = (x: Partial<MealLog>, more = false) => once(async () => { await db.save('meal_logs', { ...(old ? { id: old.id } : { meal_id: null }), day, slot: slot || null, ...x }); saved(); if (more) { setAdded(`${x.name} added to ${name}.`); setQ(''); back(); } else back(step ? 2 : 1); });
  const remove = old && (() => once(async () => { await db.remove('meal_logs', old.id); saved(); back(); }));
  if (log && !old) return <><Bar title="Not found" onBack={() => back()} /><p className="muted center">It was removed from this day.</p></>;
  if (old) { const f = every.find((x) => x.id === old.food_id); return <><Bar title={old.name} sub={name} onBack={() => back()} />{f && old.amount ? <Amount f={f} start={old} save={save} typed={(x) => { typed.current = x; }} /> : <Quick start={old} save={save} typed={(x) => { typed.current = x; }} />}<Move slots={slots} at={old.slot ?? ''} to={(id) => save({ ...typed.current, slot: id })} /><button className="quiet" onClick={remove}>Remove from this day</button></>; }
  const scanned = async (code: string) => {
    const known = every.find((x) => x.barcode === code); if (known) return setPick(known);
    setLooking(true); const here = () => at.current === 'scan'; // closed meanwhile: ignore the answer
    const blank = (note: string) => here() && setDraft({ facts: { barcode: code }, off: false, note });
    try {
      const o = await lookUp(code); if (!here()) return; if (!o) blank('Nobody has added this one yet. Type it in from the label once, and next time the scan finds it.');
      else { const whole = { ...o, name: o.name || '' } as FoodFacts, c = check(whole), fine = [o.kcal, o.protein, o.carbs, o.fat].every((x) => x != null) && !c.stop.length && !c.wait.length;
        if (fine) { const f = (await db.save('foods', { ...whole, origin: 'off', share: null, reply: null })) as Food; saved(); setPick(plainNum(f)); } else setDraft({ facts: o, off: true, note: 'Open Food Facts has this product, but the numbers are incomplete or don’t add up. Check them against the label.' }); }
    } catch { blank(navigator.onLine ? 'Open Food Facts isn’t answering right now. Type it in from the label instead.' : 'You’re offline, so Gradus can’t look this up. Type it in from the label, and the scan finds it next time.'); }
    finally { setLooking(false); }
  };
  if (step === 'check' && draft) return <><Bar title={draft.off ? 'Check this food' : 'New food'} onBack={() => back()} /><p className="cue">{draft.note}</p><FoodForm ctx={ctx} start={draft.facts} off={draft.off} shared={shared.map(plainNum)} done={(f) => setPick(plainNum(f))} /></>;
  if (step === 'scan') return <><Bar title="Scan a barcode" onBack={() => back()} />{looking ? <p className="center muted" role="status">Looking it up</p> : <Scanner found={scanned} />}</>;
  if (step === 'amount' && pick) return <><Bar title={pick.name} sub={name} onBack={() => back()} /><Amount f={pick} last={[...logs].filter((l) => l.food_id === pick.id).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]} save={save} /></>;
  if (step === 'new') return <><Bar title="New food" onBack={() => back()} /><FoodForm ctx={ctx} name={q} shared={shared.map(plainNum)} done={(f) => setPick(plainNum(f))} /></>;
  const recent = [...new Map([...logs].filter((l) => l.food_id).sort((a, b) => a.updated_at.localeCompare(b.updated_at)).map((l) => [l.food_id, l])).keys()].reverse().map((id) => every.find((f) => f.id === id)).filter((f): f is Food => !!f).slice(0, 12);
  const pool = from === 'mine' ? mine.map(plainNum) : every.filter((f) => !twice.has(f.id)), found = q.trim() ? search(pool, q) : from === 'mine' ? [...pool].sort((a, b) => a.name.localeCompare(b.name)) : recent.length ? recent : [...pool].sort((a, b) => a.name.localeCompare(b.name));
  return <><Bar title={`Add to ${name}`} onBack={() => back()} />
    <input type="search" aria-label="Search foods" placeholder="Search foods" value={q} onChange={(x) => { setQ(x.target.value); setAdded(''); }} />
    <button className="second" onClick={() => { setLooking(false); open('scan'); }}><Icon name="scan" size={20} />Scan a barcode</button>
    <div className="seg" role="group" aria-label="Where to look">{([['all', 'All foods'], ['mine', 'My foods']] as const).map(([k, t]) => <button key={k} aria-pressed={k === from} onClick={() => setFrom(k)}>{t}</button>)}</div>
    {added && <p role="status" className="up">{added}</p>}
    <section className="card">{!q.trim() && from === 'all' && recent.length > 0 && <h2>Recent</h2>}{!found.length && <p className="muted">{from === 'mine' && !q.trim() ? 'You haven’t added any foods yet.' : `Nothing called “${q.trim()}”. Add it once and it’s there next time.`}</p>}
      {found.slice(0, 40).map((f) => <button className="row tap slim" key={f.id} onClick={() => setPick(f)}><div><b>{f.name}</b><span className="muted small">{[f.brand, `${Math.round(f.protein)} g protein`, mine.some((m) => m.id === f.id) ? 'yours' : ''].filter(Boolean).join(', ')}</span></div><span className="side small"><b>{n0(f.kcal)} kcal</b>per 100 {f.basis}</span></button>)}
      {found.length > 40 && <p className="muted small">Type more to narrow it down.</p>}</section>
    <button className="second" onClick={() => open('new')}><Icon name="plus" size={18} />Add a new food</button>
    {quick ? <Quick save={save} /> : <button className="quiet" onClick={() => setQuick(true)}>Just type calories and macros</button>}
    {added && <button className="primary" onClick={() => back()}>Done</button>}</>;
}
const Move = ({ slots, at, to }: { slots: Slot[]; at: string; to: (id: string) => void }) => <section className="card"><b className="small">Move to</b><div className="chips">{slots.map((s) => <button key={s.id} aria-pressed={s.id === at} onClick={() => s.id !== at && to(s.id)}>{s.name}</button>)}</div></section>;
function Amount({ f, start, last, save, typed }: { typed?: (x: Partial<MealLog>) => void; f: Food; start?: MealLog; last?: MealLog; save: (x: Partial<MealLog>, more?: boolean) => void }) {
  const was = start ?? last, [by, setBy] = useState<'weight' | 'serving'>(!was && f.serving ? 'serving' : 'weight'), [v, set] = useState(was?.amount ? String(was.amount) : f.serving ? '1' : '100');
  const bad = (by === 'serving' ? odd(v) : oddBig(v)) ? ODD : '', amount = by === 'serving' ? num(v) * (f.serving ?? 0) : num(v, true), p = portion(f, amount), ok = amount > 0 && amount <= 10000, row = { name: f.name, food_id: f.id, amount: Math.round(amount * 10) / 10, unit: f.basis, ...p };
  useEffect(() => { typed?.(ok && v !== String(was?.amount) ? row : {}); });
  const flip = (k: 'weight' | 'serving') => { if (k === by) return; setBy(k); set(String(k === 'serving' ? Math.round((amount / f.serving!) * 100) / 100 || 1 : Math.round(amount * 10) / 10)); };
  return <form className="card" onSubmit={(e) => { e.preventDefault(); if (ok) save(row); }}>{f.serving ? <div className="seg" role="group" aria-label="Measure by">{([['weight', f.basis === 'g' ? 'Grams' : 'Millilitres'], ['serving', `${f.serving_name || 'serving'}, ${f.serving} ${f.basis}`]] as const).map(([k, t]) => <button type="button" key={k} aria-pressed={k === by} onClick={() => flip(k)}>{t}</button>)}</div> : null}
    <label>{by === 'serving' ? 'How many?' : `How much, ${f.basis}?`}<input inputMode="decimal" enterKeyHint="done" value={v} onFocus={(e) => e.target.select()} onChange={(e) => set(e.target.value)} /></label>{bad && <p className="bad small" role="alert">{bad}</p>}{amount > 10000 && <p className="bad small" role="alert">That’s over 10 kg. Check the amount.</p>}
    <div className="four">{([['kcal', n0(p.kcal)], ['protein', g(p.protein)], ['carbs', g(p.carbs)], ['fat', g(p.fat)]] as const).map(([t, x]) => <span key={t}><b>{x}</b><span className="muted small">{t}</span></span>)}</div>
    {f.origin === 'off' && <p className="muted small">From <a href={`https://world.openfoodfacts.org/product/${f.barcode}`} target="_blank" rel="noreferrer">Open Food Facts</a>, filled in by volunteers. Compare it with the label. You can correct it under My foods.</p>}
    {f.source === 'typical' && <p className="muted small">Typical values. If yours has a label, the label is more exact.</p>}
    <button className="primary" disabled={!ok}>{start ? 'Save' : 'Add'}</button>{!start && <button type="button" className="quiet" disabled={!ok} onClick={() => save(row, true)}>Add and pick another</button>}</form>;
}
function Quick({ start, save, typed }: { typed?: (x: Partial<MealLog>) => void; start?: MealLog; save: (x: Partial<MealLog>) => void }) {
  const s = (x?: number | null) => (x != null ? String(Number(x)) : ''), [f, set] = useState({ name: start?.name ?? '', kcal: s(start?.kcal), protein: s(start?.protein), carbs: s(start?.carbs), fat: s(start?.fat) }), v = (x: string, big = false) => (x.trim() ? num(x, big) : null);
  const m = { protein: v(f.protein), carbs: v(f.carbs), fat: v(f.fat) }, kcal = v(f.kcal, true) ?? (m.protein || m.carbs || m.fat ? kcalOf({ protein: m.protein ?? 0, carbs: m.carbs ?? 0, fat: m.fat ?? 0 }) : null);
  const bad = oddBig(f.kcal) || odd(f.protein, f.carbs, f.fat) ? ODD : (kcal ?? 0) > 9999 || Math.max(m.protein ?? 0, m.carbs ?? 0, m.fat ?? 0) > 1000 ? 'That looks too high. Check the numbers.' : '', row = { name: f.name.trim() || 'Quick entry', kcal, ...m };
  useEffect(() => { typed?.(kcal != null && !bad ? row : {}); });
  return <form className="card" onSubmit={(e: FormEvent) => { e.preventDefault(); if (kcal != null && !bad) save(row); }}><label>What was it?<input maxLength={80} value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></label><MacroInputs f={f} set={(x) => set({ ...f, ...x })} />{bad && <p className="bad small" role="alert">{bad}</p>}<button className="primary" disabled={kcal == null || !!bad}>{start ? 'Save' : 'Add'}</button></form>;
}
interface M4 { kcal: string; protein: string; carbs: string; fat: string }
const MacroInputs = ({ f, set }: { f: M4; set: (x: Partial<M4>) => void }) => <div className="two gap">{([['kcal', 'Calories'], ['protein', 'Protein, g'], ['carbs', 'Carbs, g'], ['fat', 'Fat, g']] as const).map(([k, t]) => <label key={k}>{t}<input inputMode="decimal" value={f[k]} onChange={(e) => set({ [k]: e.target.value })} /></label>)}</div>;

function FoodForm({ ctx: { db, saved }, food, start, off, name, shared, done }: { ctx: Ctx; food?: Food; start?: Partial<FoodFacts>; off?: boolean; name?: string; shared: FoodFacts[]; done: (f: Food) => void }) {
  const from = food ?? start, outside = off || food?.origin === 'off';
  const s = (x?: number | null) => (x != null ? String(Number(x)) : ''), [f, set] = useState({ name: from?.name ?? name?.trim() ?? '', brand: from?.brand ?? '', basis: from?.basis ?? ('g' as 'g' | 'ml'), kcal: s(from?.kcal), protein: s(from?.protein), carbs: s(from?.carbs), fat: s(from?.fat), fibre: s(from?.fibre), serving: s(from?.serving), serving_name: from?.serving_name ?? '' });
  const [per, setPer] = useState<'100' | 'serving'>('100'), [share, setShare] = useState(food?.share === 'pending'), [tried, setTried] = useState(false), once = useOnce(), size = num(f.serving, true), k = per === 'serving' && size ? 100 / size : 1, r = (x: string, big = false) => Math.round(num(x, big) * k * 10) / 10;
  const facts: FoodFacts = { name: f.name.trim(), brand: f.brand.trim() || null, basis: f.basis, kcal: r(f.kcal, true), protein: r(f.protein), carbs: r(f.carbs), fat: r(f.fat), fibre: f.fibre.trim() ? r(f.fibre) : null, serving: size || null, serving_name: f.serving_name.trim() || null };
  const c = check(facts, shared), empty = [f.kcal, f.protein, f.carbs, f.fat].some((x) => !x.trim()), strange = oddBig(f.kcal, f.serving) || odd(f.protein, f.carbs, f.fat, f.fibre), stop = [...(strange ? [ODD] : []), ...(empty ? ['Fill in calories, protein, carbs and fat. Use 0 if there is none.'] : []), ...(per === 'serving' && !size ? ['Type how big a serving is.'] : []), ...c.stop];
  const submit = (e: FormEvent) => { e.preventDefault(); setTried(true); if (stop.length || (share && c.wait.length)) return; void once(async () => { const next = share ? 'pending' : food?.share === 'approved' ? 'approved' : null; done((await db.save('foods', { ...(food ? { id: food.id } : {}), ...facts, barcode: from?.barcode ?? null, origin: outside ? 'off' : null, share: outside ? null : next, reply: null })) as Food); saved(); }); };
  return <form className="card" onSubmit={submit}>
    <label>Name<input maxLength={80} value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} placeholder="Say if it’s raw or cooked" /></label><label>Brand (optional)<input maxLength={60} value={f.brand} onChange={(e) => set({ ...f, brand: e.target.value })} /></label>
    <div className="seg" role="group" aria-label="Solid or liquid">{([['g', 'Food, in grams'], ['ml', 'Drink, in ml']] as const).map(([b, t]) => <button type="button" key={b} aria-pressed={b === f.basis} onClick={() => set({ ...f, basis: b })}>{t}</button>)}</div>
    <div className="two gap"><label>One serving, {f.basis} (optional)<input inputMode="decimal" value={f.serving} onChange={(e) => set({ ...f, serving: e.target.value })} /></label><label>Called<input maxLength={40} value={f.serving_name} placeholder="slice, scoop, bar" onChange={(e) => set({ ...f, serving_name: e.target.value })} /></label></div>
    <b className="small">The numbers below are for</b><div className="seg" role="group" aria-label="Numbers are for">{([['100', `100 ${f.basis}`], ['serving', 'One serving']] as const).map(([p, t]) => <button type="button" key={p} aria-pressed={p === per} onClick={() => setPer(p)}>{t}</button>)}</div>
    <MacroInputs f={f} set={(x) => set({ ...f, ...x })} /><label>Fibre, g (optional)<input inputMode="decimal" value={f.fibre} onChange={(e) => set({ ...f, fibre: e.target.value })} /></label>
    {outside ? <p className="muted small">This came from Open Food Facts, so it stays in your own foods. Others get it by scanning the same barcode.</p> : <button type="button" className="row tap tick" role="checkbox" aria-checked={share} onClick={() => setShare(!share)}><span className="check">{share && <Icon name="check" size={18} />}</span><div><b>Send it to the shared list</b><span className="muted small">Everyone can find it once it’s approved. Your name isn’t shown.</span></div></button>}
    {(tried || !empty) && [...(tried || strange ? stop : c.stop)].map((x) => <p className="bad small" role="alert" key={x}>{x}</p>)}{!empty && c.wait.map((x) => <p className="was small" role="alert" key={x}>{x}{share ? ' Fix this before sharing, or keep the food to yourself.' : ''}</p>)}
    <button className="primary" disabled={share && !empty && c.wait.length > 0}>Save food</button></form>;
}
const SHARE = { pending: 'Waiting for approval', approved: 'In the shared list', rejected: 'Not added to the shared list' };
export function MyFoods({ ctx, open, inside }: { ctx: Ctx; open?: string; inside?: boolean }) {
  const mine = useAll<Food>(ctx.db, 'foods'), shared = useAll<Food>(ctx.db, 'shared_foods'); if (!mine || !shared) return null;
  const setOpen = (step: string | null) => (step ? ctx.go({ food: 'mine', step }) : ctx.back());
  const all = shared.map(plainNum), f = open && open !== 'new' ? mine.find((x) => x.id === open) : undefined;
  if (open && (f || open === 'new')) return <><Bar title={f ? 'Edit food' : 'New food'} onBack={() => setOpen(null)} />{f?.reply && <p className="cue">{f.reply}</p>}<FoodForm ctx={ctx} food={f && plainNum(f)} shared={all.filter((x) => !f || f.share !== 'approved' || !sameFood(x, f))} done={() => setOpen(null)} />{f && <button className="quiet" onClick={async () => { if (!confirm(`Delete ${f.name}? Days you already logged stay.`)) return; await ctx.db.remove('foods', f.id); ctx.saved(); setOpen(null); }}>Delete food</button>}</>;
  return <>{!inside && <Bar title="My foods" onBack={() => ctx.back()} />}<div className="cols"><div><button className="second" onClick={() => setOpen('new')}><Icon name="plus" size={18} />Add a new food</button><p className="muted small">Only you see these, unless you send one to the shared list. That list has {all.length} foods now.</p></div><div>
    <section className="card">{!mine.length && <p className="muted">None yet.</p>}{mine.map(plainNum).sort((a, b) => a.name.localeCompare(b.name)).map((x) => <button className="row tap" key={x.id} onClick={() => setOpen(x.id)}><div><b>{x.name}</b><span className="muted small">{facts(x)}</span>{x.share && <span className={`small line ${x.share === 'rejected' ? 'bad' : x.share === 'approved' ? 'up' : 'was'}`}>{SHARE[x.share]}</span>}</div></button>)}</section></div></div></>;
}

type Pending = FoodFacts & { id: string };
/** Only the reviewer gets a list; the server refuses everyone else. */
const REVIEWED = 'gradus-reviewed';
function useReviews() {
  const [list, setList] = useState<Pending[] | null>(null), [done, setDone] = useState(false);
  const load = async () => { try { if (!navigator.onLine) return; const a = await sb.rpc('is_admin'); if (a.error || a.data !== true) return; const r = await sb.rpc('pending_foods'); if (!r.error && Array.isArray(r.data)) setList((r.data as Food[]).map(plainNum) as Pending[]); } catch { /* next time */ } finally { setDone(true); } };
  useEffect(() => { const f = () => void load(); f(); addEventListener(REVIEWED, f); return () => removeEventListener(REVIEWED, f); }, []);
  return { list, load, done };
}
export function Review({ ctx }: { ctx: Ctx }) {
  const { list, done } = useReviews(), shared = useAll<Food>(ctx.db, 'shared_foods'); if (!shared) return null;
  return <><Bar title="Foods to review" onBack={() => ctx.back()} />{!list ? <p className="muted center">{done ? 'You need a connection to review foods.' : 'One moment'}</p> : !list.length ? <p className="muted center">All done.</p> : list.map((f) => <ReviewOne key={f.id} f={f} shared={shared.map(plainNum)} same={list.filter((x) => x.id !== f.id && sameFood(x, f)).length} done={() => { dispatchEvent(new Event(REVIEWED)); ctx.saved(); }} />)}</>;
}
function ReviewOne({ f, shared, same, done }: { f: Pending; shared: Food[]; same: number; done: () => void }) {
  const s = (x: number | null) => (x == null ? '' : String(x)), [v, set] = useState({ name: f.name, brand: f.brand ?? '', kcal: s(f.kcal), protein: s(f.protein), carbs: s(f.carbs), fat: s(f.fat) }), [no, setNo] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const e: FoodFacts = { ...f, name: v.name.trim(), brand: v.brand.trim() || null, kcal: num(v.kcal, true), protein: num(v.protein), carbs: num(v.carbs), fat: num(v.fat) }, c = check(e, shared), close = search(shared, e.name.split(/[ ,]/)[0] ?? '').slice(0, 3);
  const send = async (ok: boolean, answer: string | null) => { setBusy(true); const r = await sb.rpc('review_food', { food: f.id, ok, edited: ok ? e : null, answer }); setBusy(false); if (r.error) setErr(/already/.test(r.error.message) ? 'Someone already handled this one.' : 'That didn’t go through. Try again.'); else done(); };
  return <section className="card"><label>Name<input maxLength={80} value={v.name} onChange={(x) => set({ ...v, name: x.target.value })} /></label><label>Brand<input maxLength={60} value={v.brand} onChange={(x) => set({ ...v, brand: x.target.value })} /></label><p className="muted small">Per 100 {f.basis}{f.serving ? `, one ${f.serving_name || 'serving'} is ${f.serving} ${f.basis}` : ''}{f.barcode ? <>. <a href={`https://world.openfoodfacts.org/product/${f.barcode}`} target="_blank" rel="noreferrer">Look up barcode {f.barcode}</a></> : ''}</p><MacroInputs f={v} set={(x) => set({ ...v, ...x })} />
    {[...c.stop, ...c.wait].map((x) => <p className="bad small" key={x}>{x}</p>)}{!c.stop.length && !c.wait.length && <p className="up small">Passed the automatic checks.</p>}{same > 0 && <p className="small was">{same} other {same === 1 ? 'person' : 'entry'} sent the same food.</p>}
    {close.length > 0 && <div><b className="small">Close matches already there</b>{close.map((x) => <p className="muted small" key={x.id}>{x.name}: {facts(x)}</p>)}</div>}{err && <p className="bad small" role="alert">{err}</p>}
    {no ? <><b className="small">Why not?</b><div className="chips">{['The numbers look wrong', 'It’s already in the list', 'The name isn’t clear enough', 'Not a real product'].map((x) => <button key={x} disabled={busy} onClick={() => send(false, x)}>{x}</button>)}</div><button className="quiet" onClick={() => setNo(false)}>Cancel</button></> : <div className="two gap"><button className="primary" disabled={busy || c.stop.length > 0} onClick={() => send(true, null)}>Approve</button><button className="second" disabled={busy} onClick={() => setNo(true)}>Decline</button></div>}</section>;
}

export function SlotsScreen({ ctx }: { ctx: Ctx }) {
  const s = useSettings(ctx); if (!s.ready) return null;
  const l = s.slots.length ? s.slots : DEFAULT_SLOTS, set = (f: (l: Slot[]) => Slot[]) => s.set((now) => ({ slots: f(now.slots?.length ? now.slots : DEFAULT_SLOTS) })), numbered = isNumbered(l), tidy = (n: Slot[]) => (numbered ? relabel(n, 'numbers') : n);
  const swap = (id: string, by: number) => set((now) => { const n = [...now], i = n.findIndex((x) => x.id === id), j = i + by; if (i < 0 || j < 0 || j >= n.length) return n; [n[i], n[j]] = [n[j], n[i]]; return tidy(n); });
  const drop = (x: Slot) => { if (confirm(`Remove ${x.name}? What you logged there stays, under “Other”.`)) void set((now) => (now.length > 1 ? tidy(now.filter((y) => y.id !== x.id)) : now)); };
  const add = (name: string, kind: Slot['kind'], when?: Slot['when']) => set((now) => [...now, { id: crypto.randomUUID(), name, kind, ...(when ? { when } : {}) }]), next = () => l.filter((x) => x.kind === 'main' || x.kind === 'snack').length + 1;
  return <><Bar title="Your meals" onBack={() => ctx.back()} /><div className="seg big" role="group" aria-label="Name meals by">{([['names', 'Breakfast, lunch…'], ['numbers', 'Meal 1, 2, 3…']] as const).map(([k, t]) => <button key={k} aria-pressed={(k === 'numbers') === numbered} onClick={() => { if (k === 'numbers' ? !numbered : numbered || l.some((x) => x.was)) void set((now) => relabel(now, k)); }}>{t}</button>)}</div><p className="muted small">Switch whenever you like. Everything you’ve logged stays where it is.</p>
    <section className="card">{l.map((x, i) => <div key={x.id} className="slotrow"><Field need aria-label={`Name of meal ${i + 1}`} value={x.name} maxLength={40} save={(name) => set((now) => now.map((y) => (y.id === x.id ? { ...y, name, was: undefined } : y)))} />
      <span className="move"><button aria-label={`Move ${x.name} up`} disabled={!i} onClick={() => swap(x.id, -1)}><Icon name="up" size={18} /></button><button aria-label={`Move ${x.name} down`} disabled={i === l.length - 1} onClick={() => swap(x.id, 1)}><Icon name="down" size={18} /></button><button aria-label={`Remove ${x.name}`} disabled={l.length === 1} onClick={() => drop(x)}><Icon name="close" size={18} /></button></span>
      <select aria-label={`${x.name} is for`} value={x.when ?? ''} onChange={(e) => { const when = (e.target.value || undefined) as Slot['when']; void set((now) => now.map((y) => (y.id === x.id ? { ...y, when } : y))); }}><option value="">Every day</option><option value="train">Training days</option><option value="rest">Rest days</option></select></div>)}
      <b className="small">Add</b><div className="chips"><button onClick={() => add(numbered ? `Meal ${next()}` : 'Meal', 'main')}>A meal</button><button onClick={() => add(numbered ? `Meal ${next()}` : 'Snack', 'snack')}>A snack</button><button onClick={() => add('Pre-workout', 'pre', 'train')}>Pre-workout</button><button onClick={() => add('Post-workout', 'post', 'train')}>Post-workout</button></div></section></>;
}

const DAYS: [Days, string][] = [['all', 'Every day'], ['train', 'Training days'], ['rest', 'Rest days']];
export function MealPlan({ ctx, inside }: { ctx: Ctx; inside?: boolean }) {
  const { db, saved, back } = ctx, meals = useAll<Meal>(db, 'meals'), s = useSettings(ctx), [open, setOpen] = useState<string | null>(null), once = useOnce(); if (!meals || !s.ready) return null;
  const slots = s.slots.length ? s.slots : DEFAULT_SLOTS, groups = DAYS.map(([k, t]) => [t, meals.filter((m) => m.days === k).sort(byPlace)] as const).filter(([, l]) => l.length), name = (id: string) => slots.find((x) => x.id === id)?.name;
  const save = (m: Meal | null, x: Partial<Meal>) => once(async () => { await db.save('meals', { ...(m ? { id: m.id } : { weekdays: [], position: Math.max(-1, ...meals.map((y) => y.position)) + 1 }), ...x }); saved(); setOpen(null); });
  return <>{!inside && <Bar title="Meal plan" onBack={() => back()} />}<div className="cols"><div><p className="muted small">Meals you eat often. They show up in your diary, ready to tick off.</p>
    {groups.map(([t, l]) => <section className="card" key={t}><div><h2>{t}</h2><p className="muted small">{facts(sumUp(l))}</p></div>{l.map((m) => <div key={m.id}><button className="row tap tick" aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}><div><b>{m.name}</b><span className="muted small">{[name(m.slot), m.detail].filter(Boolean).join(': ')}</span></div><span className="side small"><b>{m.kcal != null ? n0(m.kcal) : '–'} kcal</b>{m.protein != null ? g(m.protein) : ''}</span></button>
      {open === m.id && <MealForm m={m} slots={slots} save={(x) => save(m, x)} del={async () => { if (!confirm(`Remove ${m.name}? Days you already ticked stay.`)) return; await db.remove('meals', m.id); saved(); setOpen(null); }} />}</div>)}</section>)}
    </div><div>{open === 'new' ? <section className="card"><MealForm slots={slots} save={(x) => save(null, x)} /><button className="quiet" onClick={() => setOpen(null)}>Cancel</button></section> : <button className="second" onClick={() => setOpen('new')}><Icon name="plus" size={18} />Add a meal</button>}
    <p className="muted small">Tip: log a meal once from its foods, then tap “Save to meal plan”. The numbers get filled in for you.</p></div></div></>;
}
function MealForm({ m, slots, save, del }: { m?: Meal; slots: Slot[]; save: (x: Partial<Meal>) => void; del?: () => void }) {
  const s = (x?: number | null) => (x != null ? String(Number(x)) : ''), [f, set] = useState({ name: m?.name ?? '', detail: m?.detail ?? '', days: m?.days ?? ('all' as Days), slot: m?.slot ?? slots[0].id, kcal: s(m?.kcal), protein: s(m?.protein), carbs: s(m?.carbs), fat: s(m?.fat) }), v = (x: string, big = false) => (x.trim() ? Math.round(num(x, big)) : null), macros = { protein: v(f.protein), carbs: v(f.carbs), fat: v(f.fat) }, kcal = v(f.kcal, true) ?? (macros.protein || macros.carbs || macros.fat ? kcalOf({ protein: macros.protein ?? 0, carbs: macros.carbs ?? 0, fat: macros.fat ?? 0 }) : null);
  const bad = oddBig(f.kcal) || odd(f.protein, f.carbs, f.fat) ? ODD : Math.max(kcal ?? 0, macros.protein ?? 0, macros.carbs ?? 0, macros.fat ?? 0) > 5000 ? 'That looks too high. Check the numbers.' : '';
  return <form className="edit" onSubmit={(e) => { e.preventDefault(); if (f.name.trim() && !bad) save({ name: f.name.trim(), detail: f.detail.trim() || null, days: f.days, slot: f.slot, kcal, ...macros }); }}>
    <label>Name<input maxLength={80} value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></label><label>What’s in it<textarea rows={3} maxLength={500} value={f.detail} onChange={(e) => set({ ...f, detail: e.target.value })} /></label><MacroInputs f={f} set={(x) => set({ ...f, ...x })} />
    <div className="two gap"><label>Meal<select value={f.slot} onChange={(e) => set({ ...f, slot: e.target.value })}>{!slots.some((x) => x.id === f.slot) && <option value={f.slot}>No set time</option>}{slots.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>When<select value={f.days} onChange={(e) => set({ ...f, days: e.target.value as Days })}>{DAYS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label></div>
    {bad && <p className="bad small" role="alert">{bad}</p>}<button className="primary" disabled={!f.name.trim() || !!bad}>Save</button>{del && <button type="button" className="quiet" onClick={del}>Remove</button>}</form>;
}
