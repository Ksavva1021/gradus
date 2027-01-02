import { useEffect, useState, type FormEvent } from 'react';
import { facts, SPORTS, sportOf, titleOf, type Activity } from './body';
import { Icon, type IconName } from './icons';
import { addDays, schedule, type DayInfo, type Label, type Mark, type Status } from './schedule';
import { dayId, weekOf } from './stats';
import { Targets } from './Targets';
import { num, today, type Workout } from './training';
import { Bar, useAll, useSessions, useSettings, useWorkouts, type Ctx } from './ui';

export const LABEL: Record<Label, [string, IconName]> = {
  done: ['Trained', 'weight'], open: ['Not finished', 'weight'], planned: ['Planned', 'weight'], rest: ['Rest', 'moon'], missed: ['Missed', 'close'],
  skipped: ['Skipped', 'skip'], injury: ['Injured', 'plaster'], sick: ['Sick', 'sick'], away: ['Away', 'plane'], none: ['Nothing planned', 'minus'],
};
export function useDays(ctx: Ctx, from: string, to: string) {
  const sessions = useSessions(ctx.db), workouts = useWorkouts(ctx.db), settings = useSettings(ctx), marks = useAll<Mark>(ctx.db, 'day_marks'), now = today();
  if (!sessions || !workouts || !settings.ready || !marks) return null;
  const cycles = settings.cycles.map((c, i, l) => (i === l.length - 1 ? { ...c, cycle: c.cycle.filter((id) => id === null || workouts.some((w) => w.id === id)) } : c));
  return { days: schedule(cycles, sessions, marks, from, to, now), sessions, workouts, settings, marks, now };
}
const nameOf = (id: string | null | undefined, l: Workout[], i?: DayInfo) => (id === null ? 'Rest' : l.find((w) => w.id === id)?.name ?? i?.sessions[0]?.name ?? '');
export const dayTitle = (i: DayInfo, l: Workout[]) => (i.sessions.length ? i.sessions.map((s) => s.name).join(', ') : ['injury', 'sick', 'away', 'rest', 'none'].includes(i.label) ? LABEL[i.label][0] : nameOf(i.plan, l, i) || LABEL[i.label][0]);
const say = (day: string, o: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
const long = (day: string) => say(day, { weekday: 'long', day: 'numeric', month: 'long' });

function Tile({ i, moved, now, on, pick, text }: { i: DayInfo; moved: Activity[]; now: string; on?: boolean; pick: () => void; text: string }) {
  const held = ['injury', 'sick', 'away', 'open'].includes(i.label), look = i.label === 'done' ? (moved.length ? 'both' : 'done') : moved.length && !held ? 'moved' : i.label;
  const dot = !moved.length || i.label === 'done' ? '' : held ? 'moved' : ['missed', 'skipped', 'planned'].includes(i.label) ? i.label : '';
  const icon = look === 'moved' ? sportOf(moved[0].kind)[2] : LABEL[i.label][1];
  return <button className={`day ${look}${i.day === now ? ' today' : ''}`} aria-pressed={on} aria-current={i.day === now ? 'date' : undefined} aria-label={`${long(i.day)}: ${text}`} onClick={pick}><span>{Number(i.day.slice(8))}</span>{i.label !== 'none' || moved.length ? <Icon name={icon} size={15} /> : null}{dot && <i className={`dot ${dot}`} />}</button>;
}
const describeDay = (i: DayInfo, moved: Activity[], l: Workout[]) => [i.label === 'none' && moved.length ? '' : i.label === 'rest' || !i.plan && !i.sessions.length ? LABEL[i.label][0] : `${dayTitle(i, l)}, ${LABEL[i.label][0].toLowerCase()}`, ...moved.map(titleOf)].filter(Boolean).join(', ');

/** Seven days at a glance, on Today. */
export function WeekStrip({ ctx, open }: { ctx: Ctx; open: (day: string) => void }) {
  const mon = weekOf(today()), d = useDays(ctx, mon, addDays(mon, 6)), acts = useAll<Activity>(ctx.db, 'activities');
  if (!d || !acts) return null;
  return <div className="month week" role="group" aria-label="This week">{[...d.days.values()].map((i) => { const m = acts.filter((a) => a.day === i.day); return <div key={i.day}><span className="muted">{say(i.day, { weekday: 'short' })}</span><Tile i={i} moved={m} now={d.now} pick={() => open(i.day)} text={describeDay(i, m, d.workouts)} /></div>; })}</div>;
}

export function Calendar({ ctx, start }: { ctx: Ctx; start?: string }) {
  const [sel, setSel] = useState(start ?? today()), [month, setMonth] = useState((start ?? today()).slice(0, 7));
  useEffect(() => { if (start) { setSel(start); setMonth(start.slice(0, 7)); } }, [start]);
  const first = `${month}-01`, from = weekOf(first), lastDay = addDays(addDays(first, 32).slice(0, 7) + '-01', -1), now = today();
  const ahead = addDays(now, 13), d = useDays(ctx, [from, sel, now].sort()[0], [lastDay, sel, ahead].sort()[2]), acts = useAll<Activity>(ctx.db, 'activities');
  if (!d || !acts) return null;
  const grid = [...d.days.values()].filter((i) => i.day >= first && i.day <= lastDay), moved = (day: string) => acts.filter((a) => a.day === day);
  const past = grid.filter((i) => i.day <= now), trained = past.filter((i) => i.label === 'done' || moved(i.day).length).length;
  const turn = (by: number) => setMonth(addDays(by > 0 ? addDays(first, 32).slice(0, 7) + '-01' : first, by > 0 ? 0 : -1).slice(0, 7));
  const seen = new Set<string>(grid.flatMap((i) => { const m = moved(i.day).length; return i.label === 'done' ? (m ? ['done', 'moved'] : ['done']) : m ? ['moved', i.label] : [i.label]; }));
  const next = [...d.days.values()].filter((i) => i.day > now && i.day <= ahead).slice(0, 7), blanks = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
  return (
    <div className="cols">
      <div>
        <section className="card cal">
          <div className="head"><button className="round" aria-label="Month before" onClick={() => turn(-1)}><Icon name="back" /></button><h2>{say(first, { month: 'long', year: 'numeric' })}</h2><button className="round flip" aria-label="Month after" onClick={() => turn(1)}><Icon name="back" /></button></div>
          {past.length > 0 && <p className="tally"><b className="d">{trained}</b><span>training {trained === 1 ? 'day' : 'days'}<br />out of {past.length}</span></p>}
          <div className="month"><>{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x, i) => <span className="dow muted" key={i} aria-hidden>{x}</span>)}</>{Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
            {grid.map((i) => <Tile key={i.day} i={i} moved={moved(i.day)} now={now} on={i.day === sel} pick={() => setSel(i.day)} text={describeDay(i, moved(i.day), d.workouts)} />)}</div>
          <div className="key">{([['done', 'Trained'], ['moved', 'Run, walk, other'], ['planned', 'Planned'], ['rest', 'Rest'], ['missed', 'Missed'], ['skipped', 'Skipped'], ['injury', 'Injured'], ['sick', 'Sick'], ['away', 'Away'], ['open', 'Not finished']] as [string, string][]).filter(([k]) => seen.has(k)).map(([k, t]) => <span key={k}><i className={`day ${k}`}>{k === 'moved' ? <Icon name="run" size={12} /> : <Icon name={LABEL[k as Label][1]} size={12} />}</i>{t}</span>)}</div>
          {grid.some((i) => moved(i.day).length && ['missed', 'skipped', 'planned', 'injury', 'sick', 'away'].includes(i.label)) && <p className="muted small">A dot means there’s something else that day too. Tap to see it.</p>}
        </section>
      </div>
      <div>
        <Day key={sel} ctx={ctx} i={d.days.get(sel)!} moved={moved(sel)} workouts={d.workouts} now={now} />
        {next.length > 0 && d.workouts.length > 0 && <section className="card"><h2>Coming up</h2>{next.map((i) => <button className="row tap slim" key={i.day} onClick={() => { setSel(i.day); setMonth(i.day.slice(0, 7)); }}><span className="muted when">{say(i.day, { weekday: 'short', day: 'numeric' })}</span><div><b>{dayTitle(i, d.workouts)}</b></div>{i.changed && <span className="small was">Changed</span>}<Icon name="change" size={18} /></button>)}<p className="muted small">Tap a day to change it. A workout you move earlier swaps places; nothing gets lost.</p></section>}
      </div>
    </div>
  );
}

const WHY: [Status, string][] = [['rest', 'Rest'], ['skipped', 'Skip it'], ['injury', 'Injured'], ['sick', 'Sick'], ['away', 'Away']];
function Day({ ctx, i, moved, workouts, now }: { ctx: Ctx; i: DayInfo; moved: Activity[]; workouts: Workout[]; now: string }) {
  const { db, uid, saved, go } = ctx, [edit, setEdit] = useState(false), [until, setUntil] = useState(i.day), [note, setNote] = useState(i.mark?.note ?? '');
  const put = async (day: string, p: Partial<Mark>) => { await db.save('day_marks', { id: await dayId(`${uid}:mark`, day), day, status: null, workout_id: null, note: note.trim() || null, deleted: false, ...p }); };
  const choose = async (status: Status | null, workout_id: string | null) => {
    await put(i.day, { status, workout_id });
    // An injury, illness or trip can cover several days at once.
    if (status === 'injury' || status === 'sick' || status === 'away') for (let d = addDays(i.day, 1), n = 0; d <= until && n < 120; d = addDays(d, 1), n++) await put(d, { status });
    saved(); setEdit(false);
  };
  const clear = async () => { if (note.trim()) await put(i.day, {}); else if (i.mark) await db.remove('day_marks', i.mark.id); saved(); setEdit(false); };
  const keepNote = async () => { const n = note.trim() || null; if (n === (i.mark?.note ?? null)) return; if (!n && i.mark && !i.mark.status && !i.mark.workout_id) await db.remove('day_marks', i.mark.id); else await put(i.day, { status: i.mark?.status ?? null, workout_id: i.mark?.workout_id ?? null, note: n }); saved(); };
  const was = i.label === 'skipped' || i.label === 'missed';
  return (
    <section className="card">
      <div><span className="muted small">{i.day === now ? 'Today' : long(i.day)}</span><h2>{dayTitle(i, workouts)}</h2>{(was || i.label === 'open' || i.label === 'planned') && <span className={`small ${was ? 'bad' : 'muted'}`}>{LABEL[i.label][0]}{i.changed && i.label === 'planned' ? ', changed by you' : ''}</span>}</div>
      {i.sessions.map((s) => <button className="row tap" key={s.id} onClick={() => go(s.finished_at ? { session: s.id, done: true } : { session: s.id })}><span className="badge weight"><Icon name="weight" /></span><div><b>{s.name}</b><span className="muted small">{s.finished_at ? 'See what you did' : 'Not finished yet. Tap to continue'}</span></div></button>)}
      {moved.map((a) => <ActivityRow key={a.id} a={a} open={() => go({ activity: a.id })} />)}
      {i.day <= now && <button className="second" onClick={() => go({ activity: 'new', day: i.day })}><Icon name="plus" size={18} />Add a run, walk or other activity</button>}
      {!edit ? <button className="second" onClick={() => setEdit(true)}><Icon name="change" size={18} />Change this day</button> : <div className="edit">
        {workouts.length > 0 && i.day >= now && <><b className="small">Do another workout</b><div className="chips blue">{workouts.map((w) => <button key={w.id} aria-pressed={i.plan === w.id} onClick={() => choose(null, w.id)}>{w.name}</button>)}</div></>}
        <b className="small">{i.day > now ? 'Or no workout' : 'Mark the day'}</b><div className="chips">{WHY.map(([k, t]) => <button key={k} aria-pressed={i.mark?.status === k} onClick={() => choose(k, k === 'skipped' ? i.plan ?? null : null)}>{t}</button>)}</div>
        <label>Injured, sick or away until<input type="date" value={until} min={i.day} max={addDays(i.day, 120)} onChange={(e) => setUntil(e.target.value || i.day)} /></label>
        <p className="muted small">“Skip it” drops the workout from this round. With everything else, it waits for you.</p>
        {i.changed && <button className="quiet" onClick={clear}>Back to the plan</button>}<button className="quiet" onClick={() => setEdit(false)}>Cancel</button></div>}
      <label>Note<input value={note} maxLength={300} placeholder="Anything worth remembering" onChange={(e) => setNote(e.target.value)} onBlur={keepNote} /></label>
      {i.day < now && <Targets ctx={ctx} day={i.day} info={i} />}
    </section>
  );
}
export const ActivityRow = ({ a, open }: { a: Activity; open: () => void }) => <button className="row tap" onClick={open}><span className="badge cardio"><Icon name={sportOf(a.kind)[2]} /></span><div><b>{titleOf(a)}</b><span className="muted small">{facts(a) || a.note}</span></div></button>;

export function ActivityScreen({ ctx, id, day }: { ctx: Ctx; id: string; day?: string }) {
  const all = useAll<Activity>(ctx.db, 'activities'); if (!all) return null;
  const a = all.find((x) => x.id === id); if (id !== 'new' && !a) return <Bar title="Activity not found" onBack={() => ctx.go({})} />;
  return <ActivityForm ctx={ctx} a={a} day={day ?? today()} last={all} />;
}
function ActivityForm({ ctx: { db, saved, back }, a, day, last }: { ctx: Ctx; a?: Activity; day: string; last: Activity[] }) {
  const recent = [...last].sort((x, y) => y.updated_at.localeCompare(x.updated_at))[0], s = (n: number | null | undefined, by: number) => (n ? String(Math.round((n / by) * 100) / 100) : '');
  const [f, set] = useState({ kind: a?.kind ?? recent?.kind ?? 'run', name: a?.name ?? '', day: a?.day ?? day, min: s(a?.seconds, 60), km: s(a?.metres, 1000), bpm: s(a?.bpm, 1), note: a?.note ?? '' });
  const t = num(f.min), km = num(f.km), bpm = Math.round(num(f.bpm)), bad = t > 2880 || km > 1000 ? 'That looks too long. Check the time and distance.' : bpm && (bpm < 20 || bpm > 260) ? 'Check the heart rate.' : '';
  const save = async (e: FormEvent) => {
    e.preventDefault(); if (bad || !(t || km)) return;
    await db.save('activities', { ...(a ? { id: a.id } : {}), kind: f.kind, name: f.name.trim() || null, day: f.day || day, seconds: Math.round(t * 60) || null, metres: Math.round(km * 1000) || null, bpm: bpm || null, note: f.note.trim() || null }); saved(); back();
  };
  return <><Bar title={a ? 'Edit activity' : 'Add activity'} onBack={back} /><form className="card" onSubmit={save}>
    <div className="chips teal" role="group" aria-label="Type">{SPORTS.map(([k, n, i]) => <button type="button" key={k} aria-pressed={k === f.kind} onClick={() => set({ ...f, kind: k })}><Icon name={i} size={18} />{n}</button>)}</div>
    <div className="two gap"><label>Time, min<input inputMode="decimal" value={f.min} onChange={(e) => set({ ...f, min: e.target.value })} /></label><label>Distance, km<input inputMode="decimal" value={f.km} onChange={(e) => set({ ...f, km: e.target.value })} /></label></div>
    <div className="two gap"><label>Average heart rate<input inputMode="numeric" value={f.bpm} onChange={(e) => set({ ...f, bpm: e.target.value })} /></label><label>Day<input type="date" value={f.day} max={today()} onChange={(e) => set({ ...f, day: e.target.value })} /></label></div>
    <label>Name<input maxLength={60} placeholder={sportOf(f.kind)[1]} value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></label>
    <label>Comment<input maxLength={300} value={f.note} onChange={(e) => set({ ...f, note: e.target.value })} /></label>
    {bad && <p className="bad small" role="alert">{bad}</p>}
    <button className="primary cardio" disabled={!(t || km) || !!bad}>Save activity</button>
    {a && <button type="button" className="quiet" onClick={async () => { if (!confirm('Delete this activity?')) return; await db.remove('activities', a.id); saved(); back(); }}>Delete</button>}
  </form></>;
}
