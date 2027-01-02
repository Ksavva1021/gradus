import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import type { Exercise, Unit } from './db';
import type { Activity } from './body';
import { ActivityRow, useDays, WeekStrip } from './Calendar';
import { Daily } from './Daily';
import { Icon } from './icons';
import { addDays, nextPlanned } from './schedule';
import { Targets } from './Targets';
import { describe, fromKg, lastTime, num, SET_NAME, today, toKg, type PlanItem, type PlanSet, type Session, type SetRow, type Workout } from './training';
import { Badge, Bar, Hero, heroFor, Quote, range, summary, useAll, useExercises, useSettings, useWorkouts, type Ctx } from './ui';
import doneImg from './img/done.jpg';

const PLAIN: PlanSet = { t: 'work', lo: 8, hi: 12 };
const order = (a: SetRow, b: SetRow) => a.position - b.position;
const useSets = (db: Ctx['db'], id: string) => useLiveQuery(async () => (await db.rows<SetRow>('sets').where('session_id').equals(id).toArray()).filter((s) => !s.deleted).sort(order), [db, id]);

async function start({ db, saved, go }: Ctx, w: Workout) {
  const s = await db.save('sessions', { workout_id: w.id, name: w.name, day: today(), started_at: new Date().toISOString(), finished_at: null });
  saved(); go({ session: s.id });
}

export function Today({ ctx, toPlan, toFood, openDay }: { ctx: Ctx; toPlan: () => void; toFood: () => void; openDay: (day: string) => void }) {
  const { db, go } = ctx, now = today(), d = useDays(ctx, addDays(now, -1), addDays(now, 21)), exercises = useExercises(db), acts = useAll<Activity>(db, 'activities');
  const [picked, setPicked] = useState<string | null>(null), [choosing, setChoosing] = useState(false);
  if (!d || !exercises || !acts) return null;
  const { workouts, sessions } = d, info = d.days.get(now)!, moved = acts.filter((a) => a.day === now), extra = <>
    <Targets ctx={ctx} day={now} info={info} />
    <section className="card">{moved.map((a) => <ActivityRow key={a.id} a={a} open={() => go({ activity: a.id })} />)}<button className="second" onClick={() => go({ activity: 'new', day: now })}><Icon name="plus" size={18} />Add a run, walk or other activity</button></section></>;
  if (!workouts.length) return <div className="cols"><div><Hero img={heroFor()} title="Build your first workout"><button className="primary" onClick={toPlan}>Go to Workouts</button></Hero>{extra}</div><div><Daily ctx={ctx} days={d.days} toFood={toFood} /><Quote /></div></div>;
  const open = sessions.filter((s) => !s.finished_at && !s.imported).sort((a, b) => b.started_at.localeCompare(a.started_at))[0];
  const next = nextPlanned(d.days, now), w = workouts.find((x) => x.id === (picked ?? open?.workout_id ?? next?.plan)) ?? workouts[0];
  const off = ['rest', 'injury', 'sick', 'away', 'skipped'].includes(info.label) && !picked && !open, isOpen = open && open.workout_id === w.id;
  return (
    <>
      <WeekStrip ctx={ctx} open={openDay} />
      <div className="cols"><div>
      {off
        ? <Hero img={heroFor(w)} title={{ injury: 'Injured', sick: 'Sick day', away: 'Away', skipped: 'Skipped today' }[info.label as string] ?? 'Rest day'} tags={[`Next: ${w.name}`]}>{(info.label === 'injury' || info.label === 'sick') && <p className="small">Your plan waits until you’re ready.</p>}<button className="ghost" onClick={() => setPicked(w.id)}>Train anyway</button></Hero>
        : <Hero img={heroFor(w)} title={w.name} tags={[`${w.items.length} exercises`, `${w.items.reduce((n, i) => n + i.sets.length, 0)} sets`]}>
            {info.label === 'done' && !open && !picked && <p className="small">You’ve trained today. This one is next.</p>}
            {isOpen ? <button className="primary" onClick={() => go({ session: open.id })}>Continue workout</button>
              : open ? <button className="primary" onClick={() => go({ session: open.id })}>Finish {open.name} first</button>
              : <button className="primary" disabled={!w.items.length} onClick={() => start(ctx, w)}>Start workout</button>}
            {!open && workouts.length > 1 && <button className="ghost" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>Do a different one</button>}
            {choosing && !open && <div className="chips blue">{workouts.map((x) => <button key={x.id} aria-pressed={x.id === w.id} onClick={() => { setPicked(x.id); setChoosing(false); }}>{x.name}</button>)}</div>}
          </Hero>}
      {extra}
      {!off && <section className="card"><h2>Exercises</h2>{w.items.map((i, n) => { const e = exercises.find((x) => x.id === i.exercise_id); return e && (
        <div className="row" key={n}><Badge kind={e.kind} /><div><b>{e.name}</b><span className="muted small">{summary(i.sets, e.kind)}</span></div></div>); })}</section>}
      </div><div>
      <Daily ctx={ctx} days={d.days} toFood={toFood} />
      <Quote />
      </div></div>
    </>
  );
}

const itemsOf = (w: Workout | undefined, sets: SetRow[], extra?: string): PlanItem[] => {
  const items = w?.items ?? [], ids = [...new Set([...sets.map((s) => s.exercise_id), ...(extra ? [extra] : [])])].filter((id) => !items.some((i) => i.exercise_id === id));
  return [...items, ...ids.map((exercise_id) => ({ exercise_id, sets: [PLAIN, PLAIN] }))];
};
const countOf = (i: PlanItem, sets: SetRow[]) => sets.filter((s) => s.exercise_id === i.exercise_id).length;

export function SessionScreen({ ctx, id, sync }: { ctx: Ctx; id: string; sync: string }) {
  const { db, saved, go, back } = ctx;
  const session = useLiveQuery(async () => (await db.rows<Session>('sessions').get(id)) ?? null, [db, id]);
  const sets = useSets(db, id), workouts = useWorkouts(db), exercises = useExercises(db);
  const [adding, setAdding] = useState(false);
  if (session === null) return <Bar title="Workout not found" onBack={() => go({})} />;
  if (!session || !sets || !workouts || !exercises) return null;
  const w = workouts.find((x) => x.id === session.workout_id), items = itemsOf(w, sets).filter((i) => exercises.some((e) => e.id === i.exercise_id));
  const nextUp = items.findIndex((i) => countOf(i, sets) < i.sets.length), left = items.filter((i) => countOf(i, sets) < i.sets.length).length;
  const finish = async () => {
    if (left && !confirm(`${left} exercise${left > 1 ? 's aren’t' : ' isn’t'} finished. Finish the workout anyway?`)) return;
    await db.save('sessions', { id, finished_at: new Date().toISOString() }); saved(); go({ session: id, done: true });
  };
  const discard = async () => {
    if (!confirm(sets.length ? `Delete this workout and its ${sets.length} logged set${sets.length > 1 ? 's' : ''}?` : 'Cancel this workout?')) return;
    for (const s of sets) await db.remove('sets', s.id);
    await db.remove('sessions', id); saved(); go({});
  };
  return (
    <>
      <Bar title={session.name} sub={sync} onBack={back} />
      {w?.cue && <section className="cue"><Icon name="note" /><p>{w.cue}</p></section>}
      <section className="card">{items.map((i, n) => {
        const e = exercises.find((x) => x.id === i.exercise_id)!, c = countOf(i, sets), full = c >= i.sets.length;
        return <button className={`row tap${n === nextUp ? ' next' : ''}`} key={i.exercise_id} onClick={() => go({ session: id, exercise: e.id })}><Badge kind={e.kind} /><div><b>{e.name}</b><span className="muted small">{summary(i.sets, e.kind)}</span></div>
          <span className={`count${full ? ' full' : ''}`}>{full ? <Icon name="check" size={18} /> : `${c}/${i.sets.length}`}<span className="sr">{full ? 'finished' : ' sets done'}</span></span></button>; })}
      </section>
      {adding
        ? <section className="card"><h2>Add an exercise</h2>{exercises.filter((e) => !items.some((i) => i.exercise_id === e.id)).map((e) => <button className="row tap" key={e.id} onClick={() => go({ session: id, exercise: e.id })}><Badge kind={e.kind} /><div><b>{e.name}</b></div></button>)}<button className="quiet" onClick={() => setAdding(false)}>Close</button></section>
        : <button className="second" onClick={() => setAdding(true)}><Icon name="plus" size={18} />Add another exercise</button>}
      <button className="primary" disabled={!sets.length} onClick={finish}>Finish workout</button>
      <button className="quiet" onClick={discard}>{sets.length ? 'Delete this workout' : 'Cancel this workout'}</button>
    </>
  );
}

export function ExerciseScreen({ ctx, id, exerciseId, sync, replace }: { ctx: Ctx; id: string; exerciseId: string; sync: string; replace: Ctx['go'] }) {
  const { db, saved, back, go } = ctx;
  const data = useLiveQuery(async () => {
    const session = await db.rows<Session>('sessions').get(id), e = await db.rows<Exercise>('exercises').get(exerciseId);
    if (!session || !e) return null;
    return { session, e, w: session.workout_id ? await db.rows<Workout>('workouts').get(session.workout_id) : undefined, last: await lastTime(db, exerciseId, session.workout_id, id) };
  }, [db, id, exerciseId]);
  const all = useSets(db, id), settings = useSettings(ctx), list = useExercises(db);
  const [picked, setPicked] = useState<number | null>(null), [extra, setExtra] = useState(0), [rested, setRested] = useState<number | null>(null);
  useEffect(() => { setPicked(null); setExtra(0); }, [exerciseId]);
  if (data === null) return <Bar title="Exercise not found" onBack={() => go({ session: id })} />;
  if (!data || !all || !list || !settings.ready) return null;
  const { e, w, last, session } = data, items = itemsOf(w, all, exerciseId).filter((i) => list.some((x) => x.id === i.exercise_id)), item = items.find((i) => i.exercise_id === exerciseId) ?? { exercise_id: exerciseId, sets: [PLAIN] };
  const unit: Unit = e.unit ?? settings.unit, mine = all.filter((s) => s.exercise_id === exerciseId);
  const rows = Math.max(item.sets.length, ...mine.map((s) => s.position)) + extra, plan = (n: number) => item.sets[Math.min(n, item.sets.length) - 1] ?? PLAIN;
  const numbers = Array.from({ length: rows }, (_, i) => i + 1), at = (l: SetRow[] | undefined, n: number) => l?.find((s) => s.position === n);
  const active = picked ?? numbers.find((n) => !at(mine, n)) ?? null;
  const following = items.find((i) => i.exercise_id !== exerciseId && countOf(i, all) < i.sets.length);
  const save = async (row: Partial<SetRow>) => {
    const old = at(mine, active!);
    await db.save('sets', { kg: null, level: null, reps: null, seconds: null, metres: null, ...row, ...(old ? { id: old.id } : {}), session_id: id, exercise_id: exerciseId, position: active! });
    saved(); setPicked(null); if (!old) { setExtra(0); setRested(Date.now()); }
  };
  const volume = mine.reduce((t, s) => t + (s.kg ?? 0) * (s.reps ?? 0), 0), lastVol = (last?.sets ?? []).reduce((t, s) => t + (s.kg ?? 0) * (s.reps ?? 0), 0);
  const reps = mine.reduce((t, s) => t + (s.reps ?? 0), 0);
  return (
    <>
      <Bar title={session.name} sub={sync} onBack={back}>{e.kind === 'weight' ? <div className="units" role="group" aria-label="Unit">{(['kg', 'lb'] as Unit[]).map((u) => <button key={u} aria-pressed={u === unit} onClick={async () => { await db.save('exercises', { id: e.id, unit: u }); saved(); }}>{u}</button>)}</div> : undefined}</Bar>
      <Hero img={heroFor(w)} small title={e.name} tags={[e.kind === 'level' ? 'Machine, numbered levels' : e.kind === 'weight' ? 'Weights' : e.kind === 'body' ? 'Bodyweight' : 'Cardio']} />
      {item.note && <section className="cue"><Icon name="note" /><p>{item.note}</p></section>}
      <div className="sets">{numbers.map((n) => {
        const d = at(mine, n), l = at(last?.sets, n), p = plan(n);
        return <button key={n} className={`set ${e.kind}${n === active ? ' now' : ''}`} onClick={() => setPicked(n)} aria-current={n === active ? 'step' : undefined}>
          <span className={`n${d ? ' ok' : ''}`}>{n}</span>
          <span className="grow"><b>{e.kind === 'cardio' ? `${range(p)} min` : `${SET_NAME[p.t]}, ${range(p)}`}</b><span className="muted small">{l ? `Last time ${describe(l, e, unit)}` : 'No result yet'}</span>{l?.note && <span className="was small">{l.note}</span>}</span>
          <span className="res"><b>{d ? describe(d, e, unit) : n === active ? 'Now' : '–'}</b>{d?.note && <span className="small">{d.note}</span>}</span></button>; })}</div>
      {active !== null
        ? <Entry key={`${exerciseId}-${active}-${unit}`} e={e} unit={unit} n={active} done={at(mine, active)} from={at(last?.sets, active)} before={at(mine, active - 1)} plan={plan(active)} save={save}
            remove={async () => { await db.remove('sets', at(mine, active)!.id); saved(); setPicked(null); }} cancel={picked !== null && !!at(mine, active) ? () => setPicked(null) : undefined} rested={rested} />
        : <>
            {e.kind !== 'cardio' && <section className="total"><span>{e.kind === 'weight' ? 'Total lifted' : 'Total reps'}</span><b className="d">{e.kind === 'weight' ? `${Math.round(fromKg(volume, unit)).toLocaleString('en-GB')} ${unit}` : reps}</b>{e.kind === 'weight' && lastVol > 0 && <span className="small">Last time {Math.round(fromKg(lastVol, unit)).toLocaleString('en-GB')} {unit}</span>}</section>}
            <button className={`primary ${e.kind}`} onClick={() => (following ? replace({ session: id, exercise: following.exercise_id }) : back())}>{following ? `Next: ${list.find((x) => x.id === following.exercise_id)?.name ?? 'exercise'}` : 'Back to workout'}</button>
            {rested && <Rest since={rested} />}
            <button className="quiet" onClick={() => setExtra(1)}>Add another set</button>
          </>}
    </>
  );
}

function Rest({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.floor((Date.now() - since) / 1000));
  return s > 1200 ? null : <p className="rest muted">Resting <b>{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</b></p>;
}

const CHIPS = ['Good form', 'Felt easy', 'Too heavy', 'Go up next time'];
const str = (n: number | null | undefined) => (n == null ? '' : String(n));
function Entry({ e, unit, n, done, from, before, plan, save, remove, cancel, rested }: { e: Exercise; unit: Unit; n: number; done?: SetRow; from?: SetRow; before?: SetRow; plan: PlanSet; save: (r: Partial<SetRow>) => void; remove: () => void; cancel?: () => void; rested: number | null }) {
  const cardio = e.kind === 'cardio', level = e.kind === 'level', base = done ?? from ?? before;
  const [a, setA] = useState(() => cardio ? str(base?.seconds != null ? Math.round(base.seconds / 6) / 10 : plan.lo) : level ? str(base?.level) : base?.kg != null ? str(fromKg(base.kg, unit)) : '');
  const [b, setB] = useState(() => cardio ? str(base?.metres != null ? base.metres / 1000 : null) : str((done ?? from)?.reps ?? plan.lo));
  const [note, setNote] = useState(done?.note ?? '');
  const clean = (v: string) => v.replace(/[^0-9.,]/g, '').slice(0, 6);
  const step = (v: string, set: (s: string) => void, by: number) => set(String(Math.max(0, Math.round((num(v) + by) * 100) / 100)));
  const ok = cardio ? num(a) > 0 || num(b) > 0 : Math.round(num(b)) > 0 && (e.kind === 'body' || a !== '');
  const log = () => save({ note: note.trim() || null, ...(cardio ? { seconds: Math.round(num(a) * 60) || null, metres: Math.round(num(b) * 1000) || null }
    : { reps: Math.round(num(b)), ...(level ? { level: num(a) } : { kg: e.kind === 'body' && !num(a) ? null : Math.round(toKg(num(a), unit) * 1e4) / 1e4 }) }) });
  const box = (name: string, u: string, v: string, set: (s: string) => void, by: number) => (
    <div className="box"><label><span>{name}<span>{u}</span></span><input inputMode="decimal" value={v} placeholder="0" onFocus={(x) => x.target.select()} onChange={(x) => set(clean(x.target.value))} /></label>
      <div><button aria-label={`Less ${name.toLowerCase()}`} onClick={() => step(v, set, -by)}><Icon name="minus" /></button><button aria-label={`More ${name.toLowerCase()}`} onClick={() => step(v, set, by)}><Icon name="plus" /></button></div></div>);
  return (
    <>
      <div className="boxes">{cardio ? <>{box('Time', 'min', a, setA, 1)}{box('Distance', 'km', b, setB, 0.1)}</>
        : <>{box(level ? 'Level' : e.kind === 'body' ? 'Added weight' : 'Weight', level ? '' : unit, a, setA, level ? 1 : unit === 'lb' ? 5 : 2.5)}{box('Reps', '', b, setB, 1)}</>}</div>
      {rested && !done && <Rest since={rested} />}
      <section className="card"><b className="small">How was this set?</b><div className="chips">{CHIPS.map((c) => <button key={c} aria-pressed={note === c} onClick={() => setNote(note === c ? '' : c)}>{c}</button>)}</div>
        <input aria-label="Comment on this set" placeholder="Or write your own comment" maxLength={200} value={note} onChange={(x) => setNote(x.target.value)} /></section>
      <button className={`primary ${e.kind}`} disabled={!ok} onClick={log}>{done ? 'Save changes' : `Log set ${n}`}</button>
      {cancel && <div className="two"><button className="quiet" onClick={cancel}>Cancel</button><button className="quiet" onClick={remove}>Remove this set</button></div>}
    </>
  );
}

export function DoneScreen({ ctx, id }: { ctx: Ctx; id: string }) {
  const { db, go } = ctx, settings = useSettings(ctx);
  const r = useLiveQuery(async () => {
    const session = await db.rows<Session>('sessions').get(id); if (!session) return null;
    const sets = (await db.rows<SetRow>('sets').where('session_id').equals(id).toArray()).filter((s) => !s.deleted).sort(order);
    const list = [];
    for (const x of [...new Set(sets.map((s) => s.exercise_id))]) {
      const e = await db.rows<Exercise>('exercises').get(x), last = await lastTime(db, x, session.workout_id, id); if (!e) continue;
      const mine = sets.filter((s) => s.exercise_id === x), load = (s: SetRow) => s.kg ?? s.level ?? s.metres ?? 0, work = (s: SetRow) => s.reps ?? s.seconds ?? 0;
      const better = mine.filter((s) => { const l = last?.sets.find((y) => y.position === s.position); return l && (load(s) > load(l) || (load(s) === load(l) && work(s) > work(l))); }).length;
      list.push({ e, mine, better });
    }
    return { session, list, sets };
  }, [db, id]);
  if (r === null) return <Bar title="Workout not found" onBack={() => go({})} />;
  if (!r || !settings.ready) return null;
  const u = settings.unit, kg = r.list.filter((x) => x.e.kind === 'weight').flatMap((x) => x.mine).reduce((t, s) => t + (s.kg ?? 0) * (s.reps ?? 0), 0);
  const mins = Math.round((Date.parse(r.session.finished_at ?? new Date().toISOString()) - Date.parse(r.session.started_at)) / 6e4), better = r.list.reduce((t, x) => t + x.better, 0);
  const notes = r.list.flatMap((x) => x.mine.filter((s) => s.note).map((s) => ({ s, e: x.e })));
  return (
    <>
      <Hero img={doneImg} title="Workout done" tags={[r.session.name, mins < 300 ? `${mins} min` : '']. filter(Boolean)} />
      <div className="tiles">
        <div className="tile weight"><span>Lifted</span><b className="d">{Math.round(fromKg(kg, u)).toLocaleString('en-GB')} {u}</b></div>
        <div className="tile level"><span>Sets</span><b className="d">{r.sets.length}</b></div>
        <div className="tile cardio wide"><span>Better than last time</span><b className="d">{better} {better === 1 ? 'set' : 'sets'}</b></div>
      </div>
      <section className="card"><h2>Exercises</h2>{r.list.map(({ e, mine, better }) => <div className="row" key={e.id}><Badge kind={e.kind} /><div><b>{e.name}</b><span className="muted small">{mine.map((s) => describe(s, e, e.unit ?? u)).join(', ')}</span></div>{better > 0 && <span className="up small">{better} better</span>}</div>)}</section>
      {notes.length > 0 && <section className="card"><h2>Your comments</h2>{notes.map(({ s, e }) => <div className="row" key={s.id}><Badge kind={e.kind} /><div><b>{s.note}</b><span className="muted small">{e.name}, set {s.position}</span></div></div>)}</section>}
      <Quote />
      <button className="primary" onClick={() => go({})}>Done</button>
      <button className="quiet" onClick={async () => { await db.save('sessions', { id, finished_at: null }); ctx.saved(); go({ session: id }); }}>Reopen this workout</button>
    </>
  );
}
