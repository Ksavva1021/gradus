import { useState, type FormEvent } from 'react';
import type { Exercise, Kind, Unit } from './db';
import { Icon } from './icons';
import { startSets } from './Train';
import { changeKind, SET_NAME, type PlanItem, type PlanSet, type SetType, type Workout } from './training';
import { Badge, Bar, Field, heroFor, KINDS, summary, useExercises, useOnce, useSettings, useWorkouts, type Ctx } from './ui';

const swap = <T,>(l: T[], i: number, by: number) => { const n = [...l], j = i + by; if (j < 0 || j >= n.length) return n; [n[i], n[j]] = [n[j], n[i]]; return n; };
const Move = ({ name, i, n, on }: { name: string; i: number; n: number; on: (by: number) => void }) => (
  <span className="move"><button aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => on(-1)}><Icon name="up" size={18} /></button><button aria-label={`Move ${name} down`} disabled={i === n - 1} onClick={() => on(1)}><Icon name="down" size={18} /></button></span>);

export function Plan({ ctx }: { ctx: Ctx }) {
  const { db, saved, go } = ctx, workouts = useWorkouts(db), exercises = useExercises(db), settings = useSettings(ctx);
  const [editing, setEditing] = useState(false), once = useOnce();
  if (!workouts || !exercises || !settings.ready) return null;
  const known = (c: (string | null)[] = []) => c.filter((id) => id === null || workouts.some((w) => w.id === id)), cycle = known(settings.cycle), set = (f: (c: (string | null)[]) => (string | null)[]) => settings.set((now) => ({ cycle: f(known(now.cycle)) }));
  const count = (w: Workout) => w.items.filter((i) => exercises.some((e) => e.id === i.exercise_id)).length;
  const add = () => once(async () => {
    const w = await db.save('workouts', { name: 'New workout', weekdays: [], position: Math.max(-1, ...workouts.map((x) => x.position)) + 1, items: [], cue: null });
    saved(); go({ workout: w.id }); // joins the cycle with its first exercise
  });
  return (
    <div className="cols"><div>
      <div className="head"><h2>Your workouts</h2><button className="plus" aria-label="New workout" onClick={add}><Icon name="plus" /></button></div>
      {!workouts.length && <section className="card"><p className="muted">None yet. Make one for each training day.</p></section>}
      <div className="grid">{workouts.map((w) => <button key={w.id} className="pic" style={{ backgroundImage: `linear-gradient(180deg,#0E101322 20%,#0E1013e6 90%),url(${heroFor(w)})` }} onClick={() => go({ workout: w.id })}><span className="d">{w.name}</span><span className="small">{count(w)} exercise{count(w) === 1 ? '' : 's'}</span></button>)}</div>
    </div><div>
      {workouts.length > 0 && <section className="card"><div className="head"><h2>Your cycle</h2><button className="quiet" onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Edit'}</button></div>
        <p className="muted small">Repeats in this order. If you miss a day, the next workout waits for you. To change a single day, use the calendar.</p>
        {cycle.map((id, i) => { const name = workouts.find((w) => w.id === id)?.name ?? 'Rest'; return <div className="row slim" key={i}><span className={`n${id ? ' ok' : ''}`}>{i + 1}</span><div><b>{name}</b></div>{editing && <><Move name={name} i={i} n={cycle.length} on={(by) => set((c) => swap(c, i, by))} /><button className="quiet small" aria-label={`Remove ${name}, day ${i + 1}`} onClick={() => set((c) => c.filter((_, j) => j !== i))}>Remove</button></>}</div>; })}
        {editing && <div className="chips"><button onClick={() => set((c) => [...c, null])}>Add rest</button>{workouts.map((w) => <button key={w.id} onClick={() => set((c) => [...c, w.id])}>Add {w.name}</button>)}</div>}
      </section>}
    </div></div>
  );
}

export function Exercises({ ctx }: { ctx: Ctx }) {
  const { db, saved } = ctx, list = useExercises(db), { ready, unit } = useSettings(ctx), [open, setOpen] = useState<string | null>(null), once = useOnce(0);
  if (!list || !ready) return null;
  const remove = async (x: Exercise) => { if (confirm(`Remove ${x.name}? Its past results stay stored, but it leaves your workouts.`)) { for (const w of await db.rows<Workout>('workouts').toArray()) if (!w.deleted && w.items.some((i) => i.exercise_id === x.id)) await db.change<Workout>('workouts', w.id, (now) => now ? { items: now.items.filter((i) => i.exercise_id !== x.id) } : null); await db.remove('exercises', x.id); saved(); } };
  return (
    <div className="cols"><div><AddExercise db={db} done={saved} /></div><div>
      <section className="card"><h2>Your exercises</h2>
        {!list.length && <p className="muted">None yet. Add the ones you do most.</p>}
        {list.map((x) => { const k = KINDS.find((q) => q[0] === x.kind)!; return (
          <div key={x.id}><button className="row tap" aria-expanded={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)}><Badge kind={x.kind} /><div><b>{x.name}</b><span className="muted small">{k[1]}, {x.kind === 'weight' ? x.unit ?? unit : k[2]}</span></div><Icon name={open === x.id ? 'up' : 'down'} size={18} /></button>
            {open === x.id && <div className="edit"><label>Name<Field need value={x.name} maxLength={80} save={async (name) => { await db.save('exercises', { id: x.id, name }); saved(); }} /></label>
              <Kinds value={x.kind} onPick={(kind) => once(async () => { if (kind === x.kind) return; await changeKind(db, x, kind, unit); saved(); })} /><p className="muted small">Changing the type keeps your past numbers.</p>
              <button className="quiet" onClick={() => remove(x)}>Remove exercise</button></div>}</div>); })}
      </section>
    </div></div>
  );
}
const Kinds = ({ value, onPick }: { value: Kind; onPick: (k: Kind) => void }) => <div className="kinds" role="group" aria-label="Type">{KINDS.map(([k, t]) => <button type="button" key={k} className={`kind ${k}`} aria-pressed={k === value} onClick={() => onPick(k)}><Icon name={k} />{t}</button>)}</div>;
function AddExercise({ db, done }: { db: Ctx['db']; done: (id: string, kind: Kind) => void }) {
  const [name, setName] = useState(''), [kind, setKind] = useState<Kind>('weight');
  const once = useOnce(0), add = (e: FormEvent) => { e.preventDefault(); const n = name.trim(); if (n) void once(async () => { const x = await db.save('exercises', { name: n, kind, unit: null }); setName(''); done(x.id, kind); }); };
  return <form className="card" onSubmit={add}><h2>Add an exercise</h2><label>Name<input value={name} maxLength={80} placeholder="Bench press" onChange={(e) => setName(e.target.value)} /></label><Kinds value={kind} onPick={setKind} /><button className="primary" disabled={!name.trim()}>Add exercise</button></form>;
}

export function WorkoutEditor({ ctx, id }: { ctx: Ctx; id: string }) {
  const { db, saved, go, back } = ctx, workouts = useWorkouts(db), exercises = useExercises(db), settings = useSettings(ctx);
  const [open, setOpen] = useState<string | null>(null), [adding, setAdding] = useState(false), once = useOnce();
  if (!workouts || !exercises || !settings.ready) return null;
  const w = workouts.find((x) => x.id === id); if (!w) return <Bar title="Workout not found" onBack={() => back()} />;
  const save = async (p: Partial<Workout>) => { await db.save('workouts', { id, ...p }); saved(); };
  // Every change builds on what is stored at that moment, so leaving a box by tapping a button saves both.
  const shown = (l: PlanItem[]) => l.filter((x) => exercises.some((e) => e.id === x.exercise_id)), items = shown(w.items);
  const change = async (f: (l: PlanItem[]) => PlanItem[]) => { await db.change<Workout>('workouts', id, (now) => now ? { items: f(shown(now.items)) } : null); saved(); };
  const setItem = (x: string, f: (i: PlanItem) => Partial<PlanItem>) => change((l) => l.map((i) => (i.exercise_id === x ? { ...i, ...f(i) } : i)));
  const addItem = (x: string, kind: Kind) => once(async () => {
    if (!items.length) await settings.set((now) => ((now.cycle ?? []).includes(id) ? {} : { cycle: [...(now.cycle ?? []), id] }));
    await change((l) => (l.some((i) => i.exercise_id === x) ? l : [...l, { exercise_id: x, sets: startSets(kind) }])); setAdding(false); setOpen(x);
  });
  const remove = async () => { if (!confirm(`Delete ${w.name}? Workouts you already logged stay.`)) return; await settings.set((now) => ({ cycle: (now.cycle ?? []).filter((c) => c !== id) })); await db.remove('workouts', id); saved(); back(); };
  return (
    <>
      <Bar title="Edit workout" onBack={() => back()} />
      <section className="card"><label>Name<Field need value={w.name} maxLength={60} save={(name) => save({ name })} /></label>
        <label>Reminder shown during the workout<Field lines={3} value={w.cue ?? ''} maxLength={600} placeholder="Tempo, rest times, anything to keep in mind" save={(cue) => save({ cue: cue || null })} /></label></section>
      <section className="card"><h2>Exercises</h2>
        {items.map((it, i) => { const e = exercises.find((x) => x.id === it.exercise_id)!, on = open === e.id, setSet = (j: number, f: (s: PlanSet) => Partial<PlanSet>) => setItem(e.id, (now) => ({ sets: now.sets.map((s, k) => (k === j ? { ...s, ...f(s) } : s)) })); return (
          <div key={it.exercise_id}><div className="row"><button className="row tap grow" aria-expanded={on} onClick={() => setOpen(on ? null : e.id)}><Badge kind={e.kind} /><div><b>{e.name}</b><span className="muted small">{summary(it.sets, e.kind)}</span></div></button><Move name={e.name} i={i} n={items.length} on={(by) => void change((l) => swap(l, l.findIndex((x) => x.exercise_id === e.id), by))} /></div>
            {on && <div className="edit">
              {it.sets.map((s, j) => <div className="plan" key={j}><select aria-label={`Set ${j + 1} type`} value={s.t} onChange={(x) => setSet(j, () => ({ t: x.target.value as SetType }))}>{Object.entries(SET_NAME).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
                <Small label={`Set ${j + 1} ${e.kind === 'cardio' ? 'minutes' : 'reps'} from`} value={s.lo} on={(lo) => setSet(j, (x) => ({ lo, hi: Math.max(lo, x.hi) }))} /><span className="muted">to</span><Small label={`Set ${j + 1} ${e.kind === 'cardio' ? 'minutes' : 'reps'} to`} value={s.hi} on={(hi) => setSet(j, (x) => ({ hi, lo: Math.min(hi, x.lo) }))} />
                <button className="x" aria-label={`Remove set ${j + 1}`} disabled={it.sets.length === 1} onClick={() => setItem(e.id, (now) => (now.sets.length > 1 ? { sets: now.sets.filter((_, k) => k !== j) } : {}))}><Icon name="minus" size={18} /></button></div>)}
              <button className="quiet" onClick={() => setItem(e.id, (now) => ({ sets: [...now.sets, { ...now.sets[now.sets.length - 1] }] }))}>Add a set</button>
              <label>Note<Field value={it.note ?? ''} maxLength={200} placeholder="For example, 2 second pause" save={(note) => setItem(e.id, () => ({ note: note || undefined }))} /></label>
              <button className="quiet" onClick={() => { setOpen(null); void change((l) => l.filter((x) => x.exercise_id !== e.id)); }}>Remove from this workout</button></div>}</div>); })}
        {!items.length && <p className="muted">Nothing here yet.</p>}
        {!adding && <button className="second" onClick={() => setAdding(true)}><Icon name="plus" size={18} />Add exercise</button>}
      </section>
      {adding && <><section className="card" hidden={exercises.every((e) => items.some((i) => i.exercise_id === e.id))}><h2>Pick an exercise</h2>{exercises.filter((e) => !items.some((i) => i.exercise_id === e.id)).map((e) => <button className="row tap" key={e.id} onClick={() => addItem(e.id, e.kind)}><Badge kind={e.kind} /><div><b>{e.name}</b></div></button>)}<button className="quiet" onClick={() => setAdding(false)}>Close</button></section><AddExercise db={db} done={addItem} /></>}
      <button className="quiet" onClick={remove}>Delete workout</button>
    </>
  );
}
function Small({ label, value, on }: { label: string; value: number; on: (n: number) => void }) {
  return <input key={value} className="small-in" aria-label={label} inputMode="numeric" enterKeyHint="done" defaultValue={value} onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} onBlur={(e) => { const n = Math.min(999, Math.round(parseFloat(e.target.value))); if (n > 0 && n !== value) on(n); else e.target.value = String(value); }} />;
}
