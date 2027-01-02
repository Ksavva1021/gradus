import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import type { Exercise, Unit } from './db';
import type { Activity } from './body';
import { ActivityRow, useDays, WeekStrip } from './Calendar';
import { FoodToday, HabitsToday, useChecklistCount } from './Daily';
import { Icon } from './icons';
import { addDays, nextPlanned } from './schedule';
import { Targets, useTargetCount } from './Targets';
import { dayId, short } from './stats';
import { describe, fromKg, lastTime, minutes, num, odd, SET_NAME, today, toKg, type PlanItem, type PlanSet, type Session, type SetRow, type Workout } from './training';
import { Badge, Bar, Hero, heroFor, Pills, Quote, range, summary, useAll, useExercises, useOnce, useSettings, useWorkouts, type Ctx } from './ui';
import doneImg from './img/done.jpg';

const PLAIN: PlanSet = { t: 'work', lo: 8, hi: 12 };
/** A sensible start for an exercise that isn't in the plan yet. */
export const startSets = (kind?: Exercise['kind']): PlanSet[] => (kind === 'cardio' ? [{ t: 'work', lo: 20, hi: 20 }] : [PLAIN, PLAIN]);
const order = (a: SetRow, b: SetRow) => a.position - b.position;
const useSets = (db: Ctx['db'], id: string) => useLiveQuery(async () => (await db.rows<SetRow>('sets').where('session_id').equals(id).toArray()).filter((s) => !s.deleted).sort(order), [db, id]);

async function start({ db, saved, go }: Ctx, w: Workout) {
  const s = await db.save('sessions', { workout_id: w.id, name: w.name, day: today(), started_at: new Date().toISOString(), finished_at: null });
  saved(); go({ session: s.id });
}

export type TodayPart = 'Workout' | 'Targets' | 'Checklist';
export function Today({ ctx, top, at, pick, toPlan, toFood, openDay }: { ctx: Ctx; top: React.ReactNode; at: TodayPart; pick: (p: TodayPart) => void; toPlan: () => void; toFood: () => void; openDay: (day: string) => void }) {
  const { db, go } = ctx, now = today(), d = useDays(ctx, addDays(now, -1), addDays(now, 21)), exercises = useExercises(db), acts = useAll<Activity>(db, 'activities');
  const [picked, setPicked] = useState<string | null>(null), [choosing, setChoosing] = useState(false);
  const once = useOnce(), ticked = useChecklistCount(ctx, d?.days.get(now)), reached = useTargetCount(ctx, now, d?.days.get(now));
  if (!d || !exercises || !acts) return null;
  const { workouts, sessions } = d, info = d.days.get(now)!, moved = acts.filter((a) => a.day === now), pills = <Pills label="Today" items={[['Workout', 'weight'], ['Targets', 'target', reached], ['Checklist', 'habits', ticked]]} at={at} pick={pick} />, extra = <section className="card">{moved.map((a) => <ActivityRow key={a.id} a={a} open={() => go({ activity: a.id })} />)}<button className="second" onClick={() => go({ activity: 'new', day: now })}><Icon name="plus" size={18} />Add a run, walk or other activity</button></section>;
  if (at === 'Targets') return <>{pills}<div className="cols"><div><Targets ctx={ctx} day={now} info={info} /></div><div><FoodToday ctx={ctx} toFood={toFood} /></div></div></>;
  if (at === 'Checklist') return <>{pills}<HabitsToday ctx={ctx} days={d.days} /></>;
  const open = sessions.filter((s) => !s.finished_at && !s.imported).sort((a, b) => b.started_at.localeCompare(a.started_at))[0];
  if (!workouts.length) return <>{pills}{top}<div className="cols"><div>{open ? <Hero img={heroFor()} title={open.name}><button className="primary" onClick={() => go({ session: open.id })}>Continue workout</button></Hero> : <Hero img={heroFor()} title="Build your first workout"><button className="primary" onClick={toPlan}>Go to Workouts</button></Hero>}{extra}</div><div><Quote /></div></div></>;
  const next = nextPlanned(d.days, now), w = workouts.find((x) => x.id === (picked ?? open?.workout_id ?? next?.plan)) ?? workouts[0];
  const off = ['rest', 'injury', 'sick', 'away', 'skipped'].includes(info.label) && !picked && !open, isOpen = open && open.workout_id === w.id;
  const list = w.items.filter((i) => exercises.some((e) => e.id === i.exercise_id));
  return (
    <>
      {pills}{top}
      <WeekStrip ctx={ctx} open={openDay} />
      <div className="cols"><div>
      {off
        ? <Hero img={heroFor(w)} title={{ injury: 'Injured', sick: 'Sick day', away: 'Away', skipped: 'Skipped today' }[info.label as string] ?? 'Rest day'} tags={[`Next: ${w.name}`]}>{(info.label === 'injury' || info.label === 'sick') && <p className="small">Your plan waits until you’re ready.</p>}<button className="ghost" onClick={() => setPicked(w.id)}>Train anyway</button></Hero>
        : <Hero img={heroFor(w)} title={w.name} tags={[`${list.length} ${list.length === 1 ? 'exercise' : 'exercises'}`, `${list.reduce((n, i) => n + i.sets.length, 0)} sets`]}>
            {info.label === 'done' && !open && !picked && <p className="small">You’ve trained today. This one is next.</p>}
            {isOpen ? <button className="primary" onClick={() => go({ session: open.id })}>Continue workout</button>
              : open ? <button className="primary" onClick={() => go({ session: open.id })}>Finish {open.name} first</button>
              : list.length ? <button className="primary" onClick={() => once(async () => { await start(ctx, w); setPicked(null); })}>Start workout</button>
              : <><p className="small">This workout has no exercises yet.</p><button className="primary" onClick={() => go({ workout: w.id })}>Add exercises</button></>}
            {!open && workouts.length > 1 && <button className="ghost" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>Do a different one</button>}
            {choosing && !open && <div className="chips blue">{workouts.map((x) => <button key={x.id} aria-pressed={x.id === w.id} onClick={() => { setPicked(x.id); setChoosing(false); }}>{x.name}</button>)}</div>}
          </Hero>}
      </div><div>
      {!off && <section className="card"><h2>Exercises</h2>{list.map((i, n) => { const e = exercises.find((x) => x.id === i.exercise_id); return e && (
        <div className="row" key={n}><Badge kind={e.kind} /><div><b>{e.name}</b><span className="muted small">{summary(i.sets, e.kind)}</span></div></div>); })}</section>}
      {extra}
      <Quote />
      </div></div>
    </>
  );
}

const itemsOf = (w: Workout | undefined, sets: SetRow[], all: Exercise[], extra?: string): PlanItem[] => {
  const items = w?.items ?? [], ids = [...new Set([...sets.map((s) => s.exercise_id), ...(extra ? [extra] : [])])].filter((id) => !items.some((i) => i.exercise_id === id));
  return [...items, ...ids.map((exercise_id) => ({ exercise_id, sets: startSets(all.find((e) => e.id === exercise_id)?.kind) }))].filter((i) => all.some((e) => e.id === i.exercise_id));
};
const countOf = (i: PlanItem, sets: SetRow[]) => new Set(sets.filter((s) => s.exercise_id === i.exercise_id).map((s) => s.position)).size;
/** Something added on the day is finished whenever you say so; only the plan can be unfinished. */
const isLeft = (i: PlanItem, sets: SetRow[], w?: Workout) => countOf(i, sets) < (w?.items.some((x) => x.exercise_id === i.exercise_id) ? i.sets.length : 1);

/** Finished workouts that got a new set since, so their end moves along. Fixing a number or comment doesn't count. */
const longer = new Set<string>();
export function SessionScreen({ ctx, id, sync, change }: { ctx: Ctx; id: string; sync: string; change: boolean }) {
  const { db, saved, go, back } = ctx;
  const session = useLiveQuery(async () => (await db.rows<Session>('sessions').get(id)) ?? null, [db, id]);
  const sets = useSets(db, id), workouts = useWorkouts(db), exercises = useExercises(db);
  const [adding, setAdding] = useState(false), once = useOnce();
  if (session === null || session?.deleted) return <><Bar title="Workout not found" onBack={() => back()} /><p className="muted center">It was deleted or cancelled.</p></>;
  if (!session || !sets || !workouts || !exercises) return null;
  const w = workouts.find((x) => x.id === session.workout_id), items = itemsOf(w, sets, exercises);
  const nextUp = items.findIndex((i) => isLeft(i, sets, w)), left = items.filter((i) => isLeft(i, sets, w)).length, closed = session.finished_at;
  const finish = () => once(async () => {
    // Changing an old workout keeps its length. Only sets added later the same day move the end.
    if (closed) { if (session.day === today() && longer.delete(id)) { await db.save('sessions', { id, finished_at: new Date().toISOString() }); saved(); } return back(); }
    if (left && !confirm(`${left} exercise${left > 1 ? 's aren’t' : ' isn’t'} finished. Finish the workout anyway?`)) return;
    await db.save('sessions', { id, finished_at: new Date().toISOString() }); saved(); go({ session: id, done: true }, true);
  });
  const discard = () => once(async () => {
    if (!confirm(sets.length ? `Delete this workout and its ${sets.length} logged set${sets.length > 1 ? 's' : ''}?` : 'Cancel this workout?')) return;
    for (const s of sets) await db.remove('sets', s.id);
    await db.remove('sessions', id); saved(); back(change ? 2 : 1);
  });
  return (
    <>
      <Bar title={session.name} sub={sync} onBack={() => back()} />
      {w?.cue && <section className="cue"><Icon name="note" /><p>{w.cue}</p></section>}
      <section className="card">{items.map((i, n) => {
        const e = exercises.find((x) => x.id === i.exercise_id)!, c = countOf(i, sets), full = !isLeft(i, sets, w);
        return <button className={`row tap${n === nextUp ? ' next' : ''}`} key={i.exercise_id} onClick={() => go({ session: id, exercise: e.id })}><Badge kind={e.kind} /><div><b>{e.name}</b><span className="muted small">{summary(i.sets, e.kind)}</span></div>
          <span className={`count${full ? ' full' : ''}`}>{full ? <Icon name="check" size={18} /> : `${c}/${i.sets.length}`}<span className="sr">{full ? 'finished' : ' sets done'}</span></span></button>; })}
      </section>
      {adding
        ? <section className="card"><h2>Add an exercise</h2>{exercises.filter((e) => !items.some((i) => i.exercise_id === e.id)).map((e) => <button className="row tap" key={e.id} onClick={() => go({ session: id, exercise: e.id })}><Badge kind={e.kind} /><div><b>{e.name}</b></div></button>)}<button className="quiet" onClick={() => setAdding(false)}>Close</button></section>
        : <button className="second" onClick={() => setAdding(true)}><Icon name="plus" size={18} />Add another exercise</button>}
      <button className="primary" disabled={!sets.length} onClick={finish}>{closed ? 'Done' : 'Finish workout'}</button>
      <button className="quiet" onClick={discard}>{sets.length ? 'Delete this workout' : 'Cancel this workout'}</button>
    </>
  );
}

export function ExerciseScreen({ ctx, id, exerciseId, sync, replace }: { ctx: Ctx; id: string; exerciseId: string; sync: string; replace: Ctx['go'] }) {
  const { db, saved, back, go } = ctx;
  const data = useLiveQuery(async () => {
    const session = await db.rows<Session>('sessions').get(id), e = await db.rows<Exercise>('exercises').get(exerciseId);
    if (!session || session.deleted || !e) return null;
    return { session, e, w: session.workout_id ? await db.rows<Workout>('workouts').get(session.workout_id) : undefined, last: await lastTime(db, exerciseId, session.workout_id, id, session.started_at) };
  }, [db, id, exerciseId]);
  const all = useSets(db, id), settings = useSettings(ctx), list = useExercises(db);
  const [picked, setPicked] = useState<number | null>(null), [extra, setExtra] = useState(0), [rested, setRested] = useState<number | null>(null), once = useOnce(), drafts = useRef<Record<string, Draft>>({});
  useEffect(() => { setPicked(null); setExtra(0); }, [exerciseId]);
  if (data === null) return <Bar title="Exercise not found" onBack={() => back()} />;
  if (!data || !all || !list || !settings.ready) return null;
  const { e, w, last, session } = data, items = itemsOf(w, all, list, exerciseId), item = items.find((i) => i.exercise_id === exerciseId) ?? { exercise_id: exerciseId, sets: [PLAIN] };
  const unit: Unit = e.unit ?? settings.unit, mine = all.filter((s) => s.exercise_id === exerciseId);
  const rows = Math.max(item.sets.length, ...mine.map((s) => s.position)) + extra, plan = (n: number) => item.sets[Math.min(n, item.sets.length) - 1] ?? PLAIN;
  const numbers = Array.from({ length: rows }, (_, i) => i + 1), at = (l: SetRow[] | undefined, n: number) => l?.find((s) => s.position === n);
  // Enough sets means finished, even when one in the middle was removed.
  const active = picked ?? (countOf(item, all) >= item.sets.length + extra ? null : numbers.find((n) => !at(mine, n)) ?? null), spare = extra > 0 && active !== null && !at(mine, active);
  const following = items.find((i) => i.exercise_id !== exerciseId && isLeft(i, all, w)), key = `${exerciseId}-${active}`;
  const since = rested ?? (session.finished_at || !all.length ? null : Math.max(...all.map((s) => Date.parse(s.updated_at))));
  const save = (row: Partial<SetRow>) => once(async () => {
    // The same set logged on two devices, or twice, is still one set.
    const old = at(mine, active!), set = old?.id ?? (await dayId(`${id}:${exerciseId}`, `${active}`));
    await db.save('sets', { kg: null, level: null, reps: null, seconds: null, metres: null, ...row, id: set, session_id: id, exercise_id: exerciseId, position: active!, deleted: false });
    delete drafts.current[key]; saved(); setPicked(null); if (!old) { setExtra(0); setRested(Date.now()); if (session.finished_at) longer.add(id); }
  });
  const volume = mine.reduce((t, s) => t + (s.kg ?? 0) * (s.reps ?? 0), 0), lastVol = (last?.sets ?? []).reduce((t, s) => t + (s.kg ?? 0) * (s.reps ?? 0), 0);
  const reps = mine.reduce((t, s) => t + (s.reps ?? 0), 0);
  return (
    <>
      <Bar title={session.name} sub={sync} onBack={() => back()}>{e.kind === 'weight' ? <div className="units" role="group" aria-label="Unit">{(['kg', 'lb'] as Unit[]).map((u) => <button key={u} aria-pressed={u === unit} onClick={async () => { await db.save('exercises', { id: e.id, unit: u }); saved(); }}>{u}</button>)}</div> : undefined}</Bar>
      <Hero img={heroFor(w)} small title={e.name} tags={[e.kind === 'level' ? 'Machine, numbered levels' : e.kind === 'weight' ? 'Weights' : e.kind === 'body' ? 'Bodyweight' : 'Cardio']} />
      {item.note && <section className="cue"><Icon name="note" /><p>{item.note}</p></section>}
      <div className="sets">{numbers.map((n) => {
        const d = at(mine, n), l = at(last?.sets, n), p = plan(n);
        return <button key={n} className={`set ${e.kind}${n === active ? ' now' : ''}`} onClick={() => setPicked(n)} aria-current={n === active ? 'step' : undefined}>
          <span className={`n${d ? ' ok' : ''}`}>{n}</span>
          <span className="grow"><b>{e.kind === 'cardio' ? `${range(p)} min` : `${SET_NAME[p.t]}, ${range(p)}`}</b><span className="muted small">{l ? `Last time ${describe(l, e, unit)}` : 'No result yet'}</span>{l?.note && <span className="was small">{l.note}</span>}</span>
          <span className="res"><b>{d ? describe(d, e, unit) : n === active ? 'Now' : '–'}</b>{d?.note && <span className="small">{d.note}</span>}</span></button>; })}</div>
      {active !== null
        ? <Entry key={key} draft={drafts.current[key]} keep={(d) => { drafts.current[key] = d; }} e={e} unit={unit} n={active} done={at(mine, active)} from={at(last?.sets, active)} before={at(mine, active - 1)} plan={plan(active)} save={save}
            remove={at(mine, active) && (async () => { if (!confirm(`Remove set ${active}?`)) return; await db.remove('sets', at(mine, active)!.id); delete drafts.current[key]; saved(); setPicked(null); })} cancel={spare || (picked !== null && !!at(mine, active)) ? () => { delete drafts.current[key]; setPicked(null); if (spare) setExtra(0); } : undefined} rested={since} />
        : <>
            {e.kind !== 'cardio' && <section className="total"><span>{e.kind === 'weight' ? 'Total lifted' : 'Total reps'}</span><b className="d">{e.kind === 'weight' ? `${Math.round(fromKg(volume, unit)).toLocaleString('en-GB')} ${unit}` : reps}</b>{e.kind === 'weight' && lastVol > 0 && <span className="small">Last time {Math.round(fromKg(lastVol, unit)).toLocaleString('en-GB')} {unit}</span>}</section>}
            <button className={`primary ${e.kind}`} onClick={() => (following ? replace({ session: id, exercise: following.exercise_id }) : back())}>{following ? `Next: ${list.find((x) => x.id === following.exercise_id)?.name ?? 'exercise'}` : 'Back to workout'}</button>
            {since && <Rest since={since} />}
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
/** What's typed but not logged yet, so looking at another set doesn't lose it. kg is the exact weight behind the rounded number on screen. */
interface Draft { a: string; b: string; note: string; kg: number | null; unit: Unit }
function Entry({ e, unit, n, done, from, before, plan, save, remove, cancel, rested, draft, keep }: { e: Exercise; unit: Unit; n: number; done?: SetRow; from?: SetRow; before?: SetRow; plan: PlanSet; save: (r: Partial<SetRow>) => void; remove?: () => void; cancel?: () => void; rested: number | null; draft?: Draft; keep: (d: Draft) => void }) {
  const cardio = e.kind === 'cardio', level = e.kind === 'level', base = done ?? from ?? before;
  const exact = (k: number | null, text: string, u: Unit) => k ?? (text && !odd(text) ? toKg(num(text), u) : null);
  const [f, set] = useState<Draft>(() => draft ? (draft.unit === unit ? draft : turn(draft)) : { kg: !cardio && !level && base?.kg != null ? Number(base.kg) : null, unit, note: done?.note ?? '', a: cardio ? str(base?.seconds != null ? Math.round(base.seconds / 6) / 10 : plan.lo) : level ? str(base?.level) : base?.kg != null ? str(fromKg(base.kg, unit)) : '', b: cardio ? str(base?.metres != null ? base.metres / 1000 : null) : str((done ?? from)?.reps ?? plan.lo) }), { a, b, note } = f;
  function turn(d: Draft): Draft { const k = exact(d.kg, d.a, d.unit); return { ...d, unit, kg: k, a: cardio || level || k == null ? d.a : str(fromKg(k, unit)) }; }
  const put = (p: Partial<Draft>) => { const d = { ...f, ...p }; set(d); keep(d); }, setA = (x: string) => put({ a: x, kg: null }), setB = (x: string) => put({ b: x }), setNote = (x: string) => put({ note: x });
  useEffect(() => { if (f.unit !== unit) set(turn(f)); }, [unit]);
  const clean = (v: string) => v.replace(cardio ? /[^0-9.,:]/g : /[^0-9.,]/g, '').slice(0, 7), mins = minutes(a) || 0, kilos = cardio || level ? 0 : exact(f.kg, a, unit) ?? 0;
  const wrong = (cardio ? Number.isNaN(minutes(a) ?? 0) : odd(a)) || odd(b) ? 'Use plain numbers, like 7.5.' : (cardio ? mins > 1440 || num(b) > 1000 : kilos > 1500 || num(b) > 999 || (level && num(a) > 999)) ? 'That looks too high. Check the number.' : '';
  const step = (v: string, set: (s: string) => void, by: number) => set(String(Math.max(0, Math.round(((cardio && v === a ? mins : num(v)) + by) * 100) / 100)));
  const ok = !wrong && (cardio ? mins > 0 || num(b) > 0 : Math.round(num(b)) > 0 && (e.kind === 'body' || a !== ''));
  const log = () => save({ note: note.trim() || null, ...(cardio ? { seconds: Math.round(mins * 60) || null, metres: Math.round(num(b) * 1000) || null }
    : { reps: Math.round(num(b)), ...(level ? { level: num(a) } : { kg: e.kind === 'body' && !kilos ? null : Math.round(kilos * 1e4) / 1e4 }) }) });
  const box = (name: string, u: string, v: string, set: (s: string) => void, by: number) => (
    <div className="box"><label><span>{name}<span>{u}</span></span><input inputMode="decimal" enterKeyHint="done" value={v} placeholder="0" onFocus={(x) => x.target.select()} onChange={(x) => set(clean(x.target.value))} /></label>
      <div><button type="button" aria-label={`Less ${name.toLowerCase()}`} onClick={() => step(v, set, -by)}><Icon name="minus" /></button><button type="button" aria-label={`More ${name.toLowerCase()}`} onClick={() => step(v, set, by)}><Icon name="plus" /></button></div></div>);
  // A tapped answer swaps with another one, but never replaces words you typed yourself.
  const parts = note.split(', ').filter(Boolean), chip = (c: string) => setNote([...parts.filter((x) => !CHIPS.includes(x)), ...(parts.includes(c) ? [] : [c])].join(', ').slice(0, 200));
  return (
    <form className="entry" onSubmit={(x) => { x.preventDefault(); if (ok) log(); }}>
      <div className="boxes">{cardio ? <>{box('Time', 'min', a, setA, 1)}{box('Distance', 'km', b, setB, 0.1)}</>
        : <>{box(level ? 'Level' : e.kind === 'body' ? 'Added weight' : 'Weight', level ? '' : unit, a, setA, level ? 1 : unit === 'lb' ? 5 : 2.5)}{box('Reps', '', b, setB, 1)}</>}</div>
      {wrong && <p className="bad small" role="alert">{wrong}</p>}
      {rested && !done && <Rest since={rested} />}
      <section className="card"><b className="small">How was this set?</b><div className="chips">{CHIPS.map((c) => <button type="button" key={c} aria-pressed={parts.includes(c)} onClick={() => chip(c)}>{c}</button>)}</div>
        <input aria-label="Comment on this set" placeholder="Or write your own comment" maxLength={200} value={note} onChange={(x) => setNote(x.target.value)} /></section>
      <button className={`primary stick ${e.kind}`} disabled={!ok}>{done ? 'Save changes' : `Log set ${n}`}</button>
      {cancel && <div className="two"><button type="button" className="quiet" onClick={cancel}>Cancel</button>{remove && <button type="button" className="quiet" onClick={remove}>Remove this set</button>}</div>}
    </form>
  );
}

export function DoneScreen({ ctx, id }: { ctx: Ctx; id: string }) {
  const { db, go, back } = ctx, settings = useSettings(ctx);
  const r = useLiveQuery(async () => {
    const session = await db.rows<Session>('sessions').get(id); if (!session || session.deleted) return null;
    const sets = (await db.rows<SetRow>('sets').where('session_id').equals(id).toArray()).filter((s) => !s.deleted).sort(order);
    const list = [];
    for (const x of [...new Set(sets.map((s) => s.exercise_id))]) {
      const e = await db.rows<Exercise>('exercises').get(x), last = await lastTime(db, x, session.workout_id, id, session.started_at); if (!e) continue;
      const mine = sets.filter((s) => s.exercise_id === x), load = (s: SetRow) => Number(s.kg ?? s.level ?? s.metres ?? 0), work = (s: SetRow) => s.reps ?? (s.metres ? -(s.seconds ?? 0) : s.seconds ?? 0), tie = e.kind === 'weight' || e.kind === 'body' ? 0.05 : 1e-6; // over the same distance, faster is better
      const better = mine.filter((s) => { const l = last?.sets.find((y) => y.position === s.position); return l && (load(s) > load(l) + tie || (Math.abs(load(s) - load(l)) <= tie && work(s) > work(l) + (s.reps == null ? 4 : 0))); }).length;
      list.push({ e, mine, better });
    }
    return { session, list, sets };
  }, [db, id]);
  if (r === null) return <><Bar title="Workout not found" onBack={() => back()} /><p className="muted center">It was deleted or cancelled.</p></>;
  if (!r || !settings.ready) return null;
  const u = settings.unit, kg = r.list.filter((x) => x.e.kind === 'weight').flatMap((x) => x.mine).reduce((t, s) => t + (s.kg ?? 0) * (s.reps ?? 0), 0);
  const mins = Math.round((Date.parse(r.session.finished_at ?? new Date().toISOString()) - Date.parse(r.session.started_at)) / 6e4), better = r.list.reduce((t, x) => t + x.better, 0);
  const notes = r.list.flatMap((x) => x.mine.filter((s) => s.note).map((s) => ({ s, e: x.e })));
  return (
    <>
      <Hero img={doneImg} title="Workout done" tags={[r.session.name, r.session.day === today() ? '' : short(r.session.day), mins > 0 && mins < 300 ? `${mins} min` : ''].filter(Boolean)} />
      <div className="tiles">
        <div className="tile weight"><span>Lifted</span><b className="d">{Math.round(fromKg(kg, u)).toLocaleString('en-GB')} {u}</b></div>
        <div className="tile level"><span>Sets</span><b className="d">{r.sets.length}</b></div>
        <div className="tile cardio wide"><span>Better than last time</span><b className="d">{better} {better === 1 ? 'set' : 'sets'}</b></div>
      </div>
      <section className="card"><h2>Exercises</h2>{r.list.map(({ e, mine, better }) => <div className="row" key={e.id}><Badge kind={e.kind} /><div><b>{e.name}</b><span className="muted small">{mine.map((s) => describe(s, e, e.unit ?? u)).join(', ')}</span></div>{better > 0 && <span className="up small">{better} better</span>}</div>)}</section>
      {notes.length > 0 && <section className="card"><h2>Your comments</h2>{notes.map(({ s, e }) => <div className="row" key={s.id}><Badge kind={e.kind} /><div><b>{s.note}</b><span className="muted small">{e.name}, set {s.position}</span></div></div>)}</section>}
      <Quote />
      <button className="primary" onClick={() => back()}>Done</button>
      <button className="quiet" onClick={() => go({ session: id, step: 'change' })}>Change this workout</button>
    </>
  );
}
