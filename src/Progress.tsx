import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Chart, show } from './Chart';
import type { Exercise, Kind } from './db';
import { applies, dayPlan, metrics, shift, short, weekly, weekOf, weekTotals, type Habit, type HabitLog, type Meal, type MealLog } from './stats';
import { describe, fromKg, today, type Session, type SetRow } from './training';
import { useExercises, useSettings, type Ctx } from './ui';

export const COLOR: Record<Kind, string> = { weight: '#4C82FA', level: '#8B62F5', body: '#E07020', cardio: '#1FA988' };

export function Progress({ ctx }: { ctx: Ctx }) {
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
        <Food ctx={ctx} sessions={d.sessions} cycle={settings.cycle} />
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
      <section className="card"><h2>Every time you did it</h2>{history.slice(0, more ? 60 : 4).map((s) => <div className="past" key={s.id}><b>{s.imported ? 'From your log book' : short(s.day)}<span className="muted small">{s.name}</span></b>
        {sets.filter((x) => x.session_id === s.id).sort((a, b) => a.position - b.position).map((x) => <p key={x.id}><span>{describe(x, e, unit)}</span>{x.note && <span className="was small">{x.note}</span>}</p>)}</div>)}{history.length > 4 && <button className="quiet" onClick={() => setMore(!more)}>{more ? 'Show less' : 'Show more'}</button>}</section>
    </>
  );
}

function Food({ ctx: { db }, sessions, cycle }: { ctx: Ctx; sessions: Session[]; cycle: (string | null)[] }) {
  const now = today(), days = Array.from({ length: 7 }, (_, i) => shift(now, i - 6)), [key, setKey] = useState<'kcal' | 'protein'>('kcal');
  const r = useLiveQuery(async () => ({
    logs: (await db.rows<MealLog>('meal_logs').where('day').aboveOrEqual(days[0]).toArray()).filter((x) => !x.deleted), meals: (await db.rows<Meal>('meals').toArray()).filter((x) => !x.deleted),
    habits: (await db.rows<Habit>('habits').toArray()).filter((x) => !x.deleted).sort((a, b) => a.position - b.position), ticks: (await db.rows<HabitLog>('habit_logs').where('day').aboveOrEqual(days[0]).toArray()).filter((x) => !x.deleted),
  }), [db, now]);
  if (!r) return null;
  const points = days.map((day) => { const l = r.logs.filter((x) => x.day === day); return { label: new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }), long: day === now ? 'Today' : short(day), value: l.length ? l.reduce((t, x) => t + (x[key] ?? 0), 0) : null }; });
  return (
    <>
      {r.logs.length > 0 && <section className="card"><h2>Food, last 7 days</h2><div className="seg" role="group" aria-label="What to show">{(['kcal', 'protein'] as const).map((k) => <button key={k} aria-pressed={k === key} onClick={() => setKey(k)}>{k === 'kcal' ? 'Calories' : 'Protein'}</button>)}</div>
        <Chart points={points} bars unit={key === 'kcal' ? 'kcal' : 'g'} color={key === 'kcal' ? '#F0527A' : '#C98A12'} name={key === 'kcal' ? 'Calories per day' : 'Protein per day'} height={160} /></section>}
      {r.habits.length > 0 && r.ticks.length > 0 && <section className="card"><h2>Checklist, last 7 days</h2>{r.habits.map((h) => <div className="dots" key={h.id}><b>{h.name}</b><span role="img" aria-label={`Done ${r.ticks.filter((t) => t.habit_id === h.id).length} of the last 7 days`}>{days.map((day) => <i key={day} className={r.ticks.some((t) => t.habit_id === h.id && t.day === day) ? 'yes' : applies(h, dayPlan(day, cycle, sessions)) ? '' : 'skip'} />)}</span></div>)}</section>}
    </>
  );
}
