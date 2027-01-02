import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Chart, show } from './Chart';
import { cardioMinutes, defOf, DEFS, facts, latest, out as shown, sportOf, titleOf, unitOf, type Activity, type Reading } from './body';
import { useDays } from './Calendar';
import type { Exercise, Kind, Row, TableName } from './db';
import { useEating } from './Food';
import { Icon } from './icons';
import { colorOf, GoalBar, NewTracker, useBody } from './Profile';
import { applies, dayPlan, metrics, shift, short, weekly, weekOf, weekTotals, type Habit, type HabitLog, type MealLog } from './stats';
import { describe, fromKg, today, type Session, type SetRow } from './training';
import { useAll, useExercises, useSettings, type Ctx } from './ui';

export const COLOR: Record<Kind, string> = { weight: '#4C82FA', level: '#8B62F5', body: '#E07020', cardio: '#1FA988' };

const PARTS = ['Training', 'Body', 'Daily'] as const;
export function Progress({ ctx }: { ctx: Ctx }) {
  const [part, setPart] = useState<(typeof PARTS)[number]>('Training');
  return <><div className="seg big" role="group" aria-label="Kind of progress">{PARTS.map((p) => <button key={p} aria-pressed={p === part} onClick={() => setPart(p)}>{p}</button>)}</div>{part === 'Training' ? <Training ctx={ctx} /> : part === 'Body' ? <BodyProgress ctx={ctx} /> : <DailyProgress ctx={ctx} />}</>;
}

function Training({ ctx }: { ctx: Ctx }) {
  const { db, go } = ctx, exercises = useExercises(db), settings = useSettings(ctx);
  const d = useLiveQuery(async () => ({ sets: (await db.rows<SetRow>('sets').toArray()).filter((s) => !s.deleted), sessions: (await db.rows<Session>('sessions').toArray()).filter((s) => !s.deleted) }), [db]);
  const [picked, setPicked] = useState<string | null>(null);
  if (!exercises || !d || !settings.ready) return null;
  const real = d.sessions.filter((s) => !s.imported && s.finished_at).sort((a, b) => b.started_at.localeCompare(a.started_at)), map = new Map(d.sessions.map((s) => [s.id, s]));
  const logged = exercises.filter((e) => d.sets.some((s) => s.exercise_id === e.id && map.has(s.session_id)));
  const newest = [...d.sets].filter((s) => logged.some((e) => e.id === s.exercise_id)).sort((a, b) => (map.get(b.session_id)?.started_at ?? '').localeCompare(map.get(a.session_id)?.started_at ?? '') || a.position - b.position)[0];
  const e = logged.find((x) => x.id === picked) ?? logged.find((x) => x.id === newest?.exercise_id);
  const week = weekOf(today()), a = weekTotals(week, d.sessions, d.sets, exercises), b = weekTotals(shift(week, -7), d.sessions, d.sets, exercises), u = settings.unit;
  return (
    <div className="cols">
      <div>
        <div className="tiles">
          <div className="tile weight wide"><span>Lifted this week</span><b className="d">{show(Math.round(fromKg(a.kg, u)))} {u}</b><span className="small">{show(Math.round(fromKg(b.kg, u)))} {u} last week</span></div>
          <div className="tile level"><span>Workouts</span><b className="d">{a.workouts}</b><span className="small">{b.workouts} last week</span></div>
          <div className="tile cardio"><span>Sets</span><b className="d">{a.sets}</b><span className="small">{b.sets} last week</span></div>
        </div>
        {e ? <ExerciseChart key={e.id} e={e} unit={e.unit ?? u} sets={d.sets.filter((s) => s.exercise_id === e.id)} sessions={map}
            picker={<label>Exercise<select value={e.id} onChange={(x) => setPicked(x.target.value)}>{logged.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>} />
          : <section className="card"><h2>No results yet</h2><p className="muted">Log a workout and each exercise gets its own chart here.</p></section>}
      </div>
      <div>
        <Activities ctx={ctx} />
        {real.length > 0 && <section className="card"><h2>Past workouts</h2>{real.slice(0, 20).map((s) => <button className="row tap" key={s.id} onClick={() => go({ session: s.id, done: true })}><div><b>{s.name}</b><span className="muted small">{short(s.day)}, {d.sets.filter((x) => x.session_id === s.id).length} sets</span></div></button>)}</section>}
      </div>
    </div>
  );
}

function ExerciseChart({ e, unit, sets, sessions, picker }: { e: Exercise; unit: 'kg' | 'lb'; sets: SetRow[]; sessions: Map<string, Session>; picker: React.ReactNode }) {
  const list = metrics(e.kind, unit), [key, setKey] = useState(list[0].key), [all, setAll] = useState(false), [more, setMore] = useState(false), m = list.find((x) => x.key === key) ?? list[0];
  const full = weekly(sets, sessions, m), points = all ? full : full.slice(-12);
  const history = [...new Set(sets.map((s) => s.session_id))].map((id) => sessions.get(id)).filter((s): s is Session => !!s).sort((a, b) => Number(a.imported ?? 0) - Number(b.imported ?? 0) || b.started_at.localeCompare(a.started_at));
  return (
    <>
      <section className="card">{picker}
        <div className="seg" role="group" aria-label="What to show">{list.map((x) => <button key={x.key} aria-pressed={x.key === m.key} onClick={() => setKey(x.key)}>{x.name}</button>)}</div>
        <Chart points={points} bars={m.bars} unit={m.unit} color={COLOR[e.kind]} name={`${e.name}, ${m.name.toLowerCase()} per week`} />
        {m.key === 'max' && <p className="muted small">An estimate from your weight and reps, not a lift you have to try.</p>}
        {full.length > 12 && <button className="quiet" onClick={() => setAll(!all)}>{all ? 'Show last 12 weeks' : 'Show everything'}</button>}
      </section>
      <section className="card"><h2>Every time you did it</h2>{history.slice(0, more ? undefined : 4).map((s) => <div className="past" key={s.id}><b>{s.imported ? 'From your log book' : short(s.day)}<span className="muted small">{s.name}</span></b>
        {sets.filter((x) => x.session_id === s.id).sort((a, b) => a.position - b.position).map((x) => <p key={x.id}><span>{describe(x, e, unit)}</span>{x.note && <span className="was small">{x.note}</span>}</p>)}</div>)}{history.length > 4 && <button className="quiet" onClick={() => setMore(!more)}>{more ? 'Show less' : 'Show more'}</button>}</section>
    </>
  );
}

/** Distance and time for runs, walks and the rest, week by week. */
function Activities({ ctx }: { ctx: Ctx }) {
  const all = useAll<Activity>(ctx.db, 'activities'), [kind, setKind] = useState<string | null>(null), [key, setKey] = useState('km');
  if (!all?.length) return null;
  const sorted = [...all].sort((a, b) => b.day.localeCompare(a.day)), kinds = [...new Set(sorted.map((a) => a.kind))], k = kind && kinds.includes(kind) ? kind : kinds[0], mine = sorted.filter((a) => a.kind === k);
  const list = metrics('cardio', 'kg'), m = list.find((x) => x.key === key) ?? list[0];
  const points = weekly(mine.map((a) => ({ session_id: a.id, seconds: a.seconds, metres: a.metres }) as SetRow), new Map(mine.map((a) => [a.id, { id: a.id, day: a.day, deleted: false } as Session])), m).slice(-12);
  return <section className="card"><h2>Runs, walks and more</h2>{kinds.length > 1 && <div className="chips teal">{kinds.map((x) => <button key={x} aria-pressed={x === k} onClick={() => setKind(x)}>{sportOf(x)[1]}</button>)}</div>}
    <div className="seg" role="group" aria-label="What to show">{list.map((x) => <button key={x.key} aria-pressed={x.key === m.key} onClick={() => setKey(x.key)}>{x.name}</button>)}</div>
    <Chart points={points} bars={m.bars} unit={m.unit} color={COLOR.cardio} name={`${sportOf(k)[1]}, ${m.name.toLowerCase()} per week`} />
    {mine.slice(0, 5).map((a) => <button className="row tap slim" key={a.id} onClick={() => ctx.go({ activity: a.id })}><div><b>{titleOf(a)}</b><span className="muted small">{short(a.day)}, {facts(a)}</span></div></button>)}</section>;
}

function BodyProgress({ ctx }: { ctx: Ctx }) {
  const b = useBody(ctx); if (!b) return null;
  const keys = [...DEFS.filter((d) => d.group !== 'daily'), ...b.trackers.filter((t) => t.name).map((t) => defOf(t.key, b.trackers)!)], has = keys.filter((d) => latest(b.readings, d.key)), goals = b.trackers.filter((t) => t.goal != null && defOf(t.key, b.trackers));
  const own = keys.filter((d) => d.group === 'own' && !has.includes(d));
  return <div className="cols"><div>
      <section className="card"><h2>Your goals</h2>{!goals.length && <p className="muted">None yet. Open anything you track and set a goal, and it shows up here.</p>}{goals.map((t) => { const d = defOf(t.key, b.trackers)!; return <button className="goal-row" key={t.id} onClick={() => ctx.go({ metric: t.key })}><span className="small muted">{d.name}</span><GoalBar d={d} t={t} now={latest(b.readings, t.key)} first={b.readings.filter((r) => r.metric === t.key).sort((x, y) => x.day.localeCompare(y.day))[0]} unit={b.unit} /></button>; })}</section>
      <button className="card link" onClick={() => ctx.go({ metric: 'body' })}><div><h2>Measure your body</h2><p className="muted small">See where to put the tape.</p></div><Icon name="ruler" size={28} /></button>
    </div><div>
      <section className="card"><h2>What you track</h2>{!has.length && !own.length && <p className="muted">Nothing recorded yet. Start with your weight or a measurement.</p>}
        {[...has, ...own].map((d) => { const mine = b.readings.filter((r) => r.metric === d.key).sort((x, y) => x.day.localeCompare(y.day)), l = mine.at(-1); return <button className="row tap" key={d.key} onClick={() => ctx.go({ metric: d.key })}><div><b>{d.name}</b><span className="muted small">{l ? short(l.day) : 'Add your first number'}</span></div><Spark v={mine.slice(-20).map((r) => Number(r.value))} color={colorOf(d)} />{l && <span className="side"><b>{show(shown(l.value, d, b.unit))}</b><span className="small"> {unitOf(d, b.unit)}</span></span>}</button>; })}
        {!has.some((d) => d.key === 'weight') && <button className="second" onClick={() => ctx.go({ metric: 'weight' })}><Icon name="plus" size={18} />Add your weight</button>}</section>
      <NewTracker ctx={ctx} n={b.trackers.length} />
    </div></div>;
}
function Spark({ v, color }: { v: number[]; color: string }) {
  if (v.length < 2) return null; const lo = Math.min(...v), hi = Math.max(...v), y = (x: number) => (hi === lo ? 14 : 25 - ((x - lo) / (hi - lo)) * 22);
  return <svg width="72" height="28" aria-hidden><polyline fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" points={v.map((x, i) => `${2 + (i * 68) / (v.length - 1)},${y(x)}`).join(' ')} /></svg>;
}

type DailyKey = 'steps' | 'cardio' | 'water' | 'kcal' | 'protein' | 'carbs' | 'fat';
const DAILY: [DailyKey, string, string, string][] = [['steps', 'Steps', 'steps', '#1FA988'], ['cardio', 'Cardio', 'min', '#E07020'], ['water', 'Water', 'L', '#4C82FA'], ['kcal', 'Calories', 'kcal', '#F0527A'], ['protein', 'Protein', 'g', '#C98A12'], ['carbs', 'Carbs', 'g', '#4C82FA'], ['fat', 'Fat', 'g', '#8B62F5']];
function DailyProgress({ ctx }: { ctx: Ctx }) {
  const { db } = ctx, now = today(), [n, setN] = useState(7), [key, setKey] = useState<DailyKey>('steps'), from = shift(now, 1 - n), week = shift(now, -6), d = useDays(ctx, week, now);
  const r = useLiveQuery(async () => {
    const since = async <T extends Row>(t: TableName) => (await db.rows<T>(t).where('day').aboveOrEqual(from < week ? from : week).toArray()).filter((x) => !x.deleted);
    const sessions = (await since<Session>('sessions')).filter((s) => !s.imported), sets = (await db.rows<SetRow>('sets').where('session_id').anyOf(sessions.map((s) => s.id)).toArray()).filter((s) => !s.deleted);
    return { logs: await since<MealLog>('meal_logs'), read: await since<Reading>('readings'), acts: await since<Activity>('activities'), sessions, sets, ticks: await since<HabitLog>('habit_logs'), habits: (await db.rows<Habit>('habits').toArray()).filter((x) => !x.deleted).sort((a, b) => a.position - b.position) };
  }, [db, now, n]);
  const eating = useEating(ctx, now); if (!r || !d || !eating) return null;
  // One line only makes sense when every day has the same target.
  const mode = eating.nutrition.mode, steady = mode === 'auto' || (mode === 'manual' && !eating.nutrition.rest) ? eating.target : null;
  const t = d.settings.targets, [, name, unit, color] = DAILY.find((x) => x[0] === key)!, goal = key === 'steps' ? t.steps : key === 'cardio' ? t.cardio : key === 'water' && t.water ? t.water / 1000 : key !== 'water' && steady ? steady[key] : undefined;
  const at = (day: string): number | null => {
    if (key === 'kcal' || key === 'protein' || key === 'carbs' || key === 'fat') { const l = r.logs.filter((x) => x.day === day); return l.length ? Math.round(l.reduce((s, x) => s + Number(x[key] ?? 0), 0)) : null; }
    if (key === 'cardio') { const ids = r.sessions.filter((s) => s.day === day).map((s) => s.id); return cardioMinutes(r.acts.filter((a) => a.day === day), r.sets.filter((s) => ids.includes(s.session_id))) || null; }
    const v = r.read.find((x) => x.metric === key && x.day === day)?.value; return v == null ? null : key === 'water' ? v / 1000 : Number(v);
  };
  const points = Array.from({ length: n }, (_, i) => shift(from, i)).map((day) => ({ label: n === 7 ? new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }) : short(day), long: day === now ? 'Today' : short(day), value: at(day) }));
  const got = points.flatMap((p) => (p.value == null ? [] : [p.value])), last7 = Array.from({ length: 7 }, (_, i) => shift(week, i));
  return <div className="cols"><div>
      <section className="card"><div className="chips light" role="group" aria-label="What to show">{DAILY.map(([k, t2]) => <button key={k} aria-pressed={k === key} onClick={() => setKey(k)}>{t2}</button>)}</div>
        <div className="seg" role="group" aria-label="Period">{[7, 30].map((x) => <button key={x} aria-pressed={x === n} onClick={() => setN(x)}>{x} days</button>)}</div>
        <Chart points={points} bars unit={unit} color={color} goal={goal} name={`${name} per day`} />
        {got.length > 0 ? <p className="muted small">Average {show(Math.round((got.reduce((a, b) => a + b, 0) / got.length) * (key === 'water' ? 10 : 1)) / (key === 'water' ? 10 : 1))} {unit} on the {got.length} {got.length === 1 ? 'day' : 'days'} you logged.{goal ? ` Target reached on ${got.filter((x) => x >= goal).length}.` : ''}</p> : <p className="muted small">Nothing logged in this period. Add it on Today or Food.</p>}</section>
    </div><div>
      {r.habits.length > 0 && <section className="card"><h2>Checklist, last 7 days</h2>{r.habits.map((h) => <div className="dots" key={h.id}><b>{h.name}</b><span role="img" aria-label={`Done ${last7.filter((day) => r.ticks.some((x) => x.habit_id === h.id && x.day === day)).length} of the last 7 days`}>{last7.map((day) => <i key={day} className={r.ticks.some((x) => x.habit_id === h.id && x.day === day) ? 'yes' : applies(h, dayPlan(d.days.get(day))) ? '' : 'skip'} />)}</span></div>)}</section>}
    </div></div>;
}
