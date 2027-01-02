import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Chart } from './Chart';
import { bmi, daysBack, defOf, DEFS, full, into, latest, log, out as shown, series, TAPE, towards, unitOf, withUnit, type Def, type Reading, type Tracker } from './body';
import { Icon } from './icons';
import { dayId, short } from './stats';
import { num, ODD, odd, oddBig, today, type Targets as Goals } from './training';
import { Bar, useAll, useOnce, useSettings, type Ctx } from './ui';

export function useBody(ctx: Ctx) {
  const readings = useAll<Reading>(ctx.db, 'readings'), trackers = useAll<Tracker>(ctx.db, 'trackers'), settings = useSettings(ctx);
  return readings && trackers && settings.ready ? { readings, trackers, settings, unit: settings.unit } : null;
}
const before = (l: Reading[], key: string, days: number) => { const from = daysBack(today(), days + 1); return l.filter((r) => r.metric === key && r.day >= from).sort((a, b) => a.day.localeCompare(b.day))[0]; };
const signed = (d: number) => { const x = Math.round(d * 10) / 10; return `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x)}`; };
const nice = (x: number) => x.toLocaleString('en-GB', { maximumFractionDigits: 2 });

export function Profile({ ctx }: { ctx: Ctx }) {
  const b = useBody(ctx), { go } = ctx; if (!b) return null;
  const { readings, trackers, settings, unit } = b, w = latest(readings, 'weight'), waist = latest(readings, 'waist'), h = settings.height;
  const Stat = ({ k, cls }: { k: string; cls: string }) => {
    const d = defOf(k, trackers)!, r = latest(readings, k), o = before(readings, k, 30), g = trackers.find((t) => t.key === k)?.goal, diff = r && o && o.day !== r.day ? shown(r.value, d, unit) - shown(o.value, d, unit) : null;
    return <button className={`tile ${cls}`} onClick={() => go({ metric: k })}><span>{d.name}</span><b className="d">{r ? <>{nice(shown(r.value, d, unit))} <small>{unitOf(d, unit)}</small></> : 'Add'}</b><span className="small">{r ? (diff != null ? `${signed(diff)} since ${short(o!.day)}` : short(r.day)) : 'Not recorded yet'}{r && g != null ? `, goal ${nice(shown(g, d, unit))}` : ''}</span></button>;
  };
  return (
    <div className="cols"><div>
      <div className="tiles">
        <Stat k="weight" cls="weight" /><Stat k="rhr" cls="kcal" />
        <div className="tile level"><span>BMI</span><b className="d">{w && h ? bmi(w.value, h) : '–'}</b><span className="small">{w && h ? '18.5–24.9 suits most adults' : 'Needs weight and height'}</span></div>
        <div className="tile cardio"><span>Waist to height</span><b className="d">{waist && h ? (Math.round((waist.value / h) * 100) / 100).toFixed(2) : '–'}</b><span className="small">{waist && h ? 'Under 0.5 is the usual advice' : 'Needs waist and height'}</span></div>
        <Stat k="fat" cls="body" /><Stat k="sleep" cls="night" />
      </div>
      <p className="muted small">BMI can’t tell muscle from fat, so it often reads high for people who lift. Waist and how you feel say more.</p>
    </div><div>
      <Height key={h ?? 0} value={h} save={(height_cm) => settings.set({ height_cm })} />
      <button className="card link" onClick={() => go({ metric: 'body' })}><div><h2>Body measurements</h2><p className="muted small">{DEFS.filter((d) => d.group === 'body' && latest(readings, d.key)).length || 'None'} of {DEFS.filter((d) => d.group === 'body').length} recorded. See where to put the tape.</p></div><Icon name="ruler" size={28} /></button>
    </div></div>
  );
}
export function DailyTargets({ ctx, toFood }: { ctx: Ctx; toFood: () => void }) {
  const s = useSettings(ctx); if (!s.ready) return null;
  return <div className="cols"><div><TargetForm t={s.targets} save={(targets) => s.set({ targets })} /></div><div>
    <button className="card link" onClick={toFood}><div><h2>Calories and macros</h2><p className="muted small">Your food target lives under Food, Target.</p></div><Icon name="food" size={26} /></button>
    <button className="card link" onClick={() => ctx.go({ metric: 'weight' })}><div><h2>Goal weight</h2><p className="muted small">Set it with your weight chart. You can give any measurement a goal.</p></div><Icon name="target" size={26} /></button></div></div>;
}
function Height({ value, save }: { value: number | null; save: (n: number | null) => void }) {
  const [v, set] = useState(value ? String(value) : ''), n = num(v), bad = odd(v) || (!!v.trim() && (n < 50 || n > 260));
  return <section className="card"><label>Height, cm<input inputMode="decimal" value={v} placeholder="For BMI and waist to height" onChange={(e) => set(e.target.value)} onBlur={() => { if (!bad && n !== (value ?? 0)) save(n || null); }} /></label>{bad && <p className="bad small" role="alert">Use centimetres, like 178.</p>}</section>;
}
function TargetForm({ t, save }: { t: Goals; save: (t: Goals) => Promise<void> }) {
  const str = (x?: number) => (x ? String(x) : ''), [f, set] = useState({ steps: str(t.steps), cardio: str(t.cardio), water: str(t.water && t.water / 1000) }), [ok, setOk] = useState(false), loaded = useRef(f), water = Math.round(num(f.water) * 1000), ch = (p: Partial<typeof f>) => { set({ ...f, ...p }); setOk(false); };
  const bad = oddBig(f.steps) || odd(f.cardio, f.water) ? ODD : num(f.steps, true) > 200000 ? 'That’s a lot of steps. Check the number.' : num(f.cardio) > 1440 ? 'A day has 1,440 minutes.' : water > 20000 ? 'Water is in litres. For two and a half litres, type 2.5.' : '';
  // When another device changes the targets, show the new ones, but leave a box alone while someone is typing in it.
  useEffect(() => {
    const was = loaded.current, now = { steps: str(t.steps), cardio: str(t.cardio), water: str(t.water && t.water / 1000) }; loaded.current = now;
    set((x) => ({ steps: x.steps === was.steps ? now.steps : x.steps, cardio: x.cardio === was.cardio ? now.cardio : x.cardio, water: x.water === was.water ? now.water : x.water }));
  }, [t.steps, t.cardio, t.water]);
  return <form className="card" onSubmit={async (e) => { e.preventDefault(); if (bad) return; await save({ steps: Math.round(num(f.steps, true)) || undefined, cardio: Math.round(num(f.cardio)) || undefined, water: water || undefined }); setOk(true); }}><h2>Daily targets</h2>
    <div className="two gap"><label>Steps<input inputMode="numeric" value={f.steps} onChange={(e) => ch({ steps: e.target.value })} /></label><label>Cardio, min<input inputMode="numeric" value={f.cardio} onChange={(e) => ch({ cardio: e.target.value })} /></label></div>
    <label>Water, litres<input inputMode="decimal" value={f.water} onChange={(e) => ch({ water: e.target.value })} /></label><p className="muted small">Your workout target follows your calendar. Leave a box empty if you don’t want that target.</p>
    {bad && <p className="bad small" role="alert">{bad}</p>}<button className="primary" disabled={!!bad}>Save targets</button>{ok && <p role="status">Saved.</p>}</form>;
}

const SPOTS: [string, number, number, number, 'l' | 'r', number][] = [ // key, x, y, half width of the tape line, label side, label y
  ['neck', 180, 70, 11, 'r', 52], ['shoulders', 180, 92, 45, 'r', 100], ['chest', 180, 120, 34, 'l', 92], ['arm', 133, 132, 12, 'l', 146], ['forearm', 121, 186, 10, 'l', 200], ['waist', 180, 170, 28, 'r', 160], ['hips', 180, 212, 36, 'r', 220], ['thigh', 160, 262, 18, 'l', 264], ['calf', 157, 356, 13, 'l', 350]];
function Figure({ sel, pick, text }: { sel: string; pick: (k: string) => void; text: (k: string) => string }) {
  const limb = (x1: number, y1: number, x2: number, y2: number, w: number) => <line {...{ x1, y1, x2, y2 }} strokeWidth={w} />, half = (
    <g stroke="url(#skin)" strokeLinecap="round" fill="url(#skin)">{limb(138, 98, 130, 150, 24)}{limb(129, 152, 118, 206, 18)}{limb(117, 212, 114, 226, 13)}<path strokeWidth="3" strokeLinejoin="round" d="M143 212c-4 32 2 64 7 92-5 22-4 42 4 88l11 0c6-40 9-62 4-88 6-28 10-54 10-84z" />{limb(158, 398, 158, 404, 11)}{limb(156, 412, 147, 417, 11)}</g>);
  return (
    <svg viewBox="0 0 360 432" className="figure" role="group" aria-label="Where to measure">
      <defs><linearGradient id="skin" gradientUnits="userSpaceOnUse" x1="0" y1="20" x2="0" y2="420"><stop stopColor="#4A5466" /><stop offset="1" stopColor="#2A313D" /></linearGradient></defs>
      <ellipse cx="180" cy="36" rx="18" ry="23" fill="url(#skin)" /><path d="M170 52h20v22h-20z" fill="url(#skin)" />
      {half}<g transform="matrix(-1 0 0 1 360 0)">{half}</g>
      <path d="M168 72C152 82 136 82 132 96c-2 14 8 26 14 42 5 14 6 24 5 36-1 16-10 24-10 46 12 12 66 12 78 0 0-22-9-30-10-46-1-12 0-22 5-36 6-16 16-28 14-42-4-14-20-14-36-24z" fill="url(#skin)" />
      {SPOTS.map(([k, x, y, r, side, ly]) => { const d = DEFS.find((q) => q.key === k)!, on = k === sel, lx = side === 'l' ? 84 : 276, edge = side === 'l' ? x - r : x + r, t = text(k); return (
        <g key={k} role="button" tabIndex={0} aria-pressed={on} aria-label={`${d.name}, ${t || 'not recorded'}`} className={on ? 'on' : ''} onClick={() => pick(k)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(k); } }}>
          <rect x={side === 'l' ? 0 : 268} y={ly - 21} width="92" height="44" rx="12" fill="transparent" className="hit" />
          <path d={`M${edge} ${y}L${lx} ${ly}`} className="lead" /><path d={`M${x - r} ${y}q${r} ${Math.max(5, r / 4)} ${r * 2} 0`} fill="none" stroke="transparent" strokeWidth="26" strokeLinecap="round" pointerEvents="stroke" /><path d={`M${edge} ${y}L${lx} ${ly}`} fill="none" stroke="transparent" strokeWidth="16" pointerEvents="stroke" /><path d={`M${x - r} ${y}q${r} ${Math.max(5, r / 4)} ${r * 2} 0`} className="tape" />
          <text x={side === 'l' ? 78 : 282} y={ly - 3} textAnchor={side === 'l' ? 'end' : 'start'}>{d.name}</text><text x={side === 'l' ? 78 : 282} y={ly + 14} textAnchor={side === 'l' ? 'end' : 'start'} className="val">{t || 'Add'}</text></g>); })}
    </svg>);
}
export function BodyScreen({ ctx }: { ctx: Ctx }) {
  const b = useBody(ctx), [sel, setSel] = useState('waist'); if (!b) return null;
  const d = defOf(sel, b.trackers)!, text = (k: string) => { const r = latest(b.readings, k), x = defOf(k, b.trackers)!; return r ? withUnit(nice(shown(r.value, x, b.unit)), unitOf(x, b.unit)) : ''; };
  return <><Bar title="Body measurements" onBack={() => ctx.back()} /><p className="muted small center">Tap a place to see how to measure it.</p>
    <Figure sel={sel} pick={setSel} text={text} />
    <section className="card"><h2>{d.name}</h2><How d={d} /><Log key={sel} ctx={ctx} d={d} unit={b.unit} /><button className="quiet" onClick={() => ctx.go({ metric: sel })}>{d.name} chart and goal</button></section>
    <p className="muted small">{TAPE}</p><NewTracker ctx={ctx} n={b.trackers.length} /></>;
}
const How = ({ d }: { d: Def }) => (d.how ? <ol className="how">{d.how.map((x) => <li key={x}>{x}</li>)}</ol> : null);
function Log({ ctx, d, unit, count = 0 }: { ctx: Ctx; d: Def; unit: 'kg' | 'lb'; count?: number }) {
  const had = useRef(count); useEffect(() => { if (count < had.current) setMsg(''); had.current = count; }, [count]); // deleted again
  const [v, set] = useState(''), [day, setDay] = useState(today()), [msg, setMsg] = useState(''), n = num(v, d.key === 'steps'), real = into(n, d, unit), empty = !v.trim() || (!n && d.group !== 'own'), bad = (d.key === 'steps' ? oddBig(v) : odd(v)) ? (/^\d+:\d\d$/.test(v.trim()) ? 'Use decimals: seven and a half hours is 7.5.' : ODD) : real > (d.max ?? 1000000) ? 'That looks too high. Check the number.' : '', on = day && day <= today() && day > '2000' ? day : today();
  return <form className="edit" onSubmit={async (e) => { e.preventDefault(); if (empty || bad) return; await log(ctx, d.key, on, real); set(''); setDay(on); setMsg(`Saved ${withUnit(nice(n), unitOf(d, unit))} for ${on === today() ? 'today' : full(on)}.`); }}>
    <div className="two gap"><label>{d.name}{unitOf(d, unit) && `, ${unitOf(d, unit)}`}<input inputMode="decimal" value={v} onChange={(e) => { set(e.target.value); setMsg(''); }} /></label><label>Day<input type="date" max={today()} value={day} onChange={(e) => setDay(e.target.value)} /></label></div>
    {bad && <p className="bad small" role="alert">{bad}</p>}<button className="primary" disabled={empty || !!bad}>Save</button>{msg && <p role="status" className="small">{msg}</p>}</form>;
}
export function NewTracker({ ctx: { db, saved, go }, n }: { ctx: Ctx; n: number }) {
  const [open, setOpen] = useState(false), [name, setName] = useState(''), [unit, setUnit] = useState(''), once = useOnce();
  if (!open) return <button className="second" onClick={() => setOpen(true)}><Icon name="plus" size={18} />Track something else</button>;
  return <form className="card" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; void once(async () => { const id = crypto.randomUUID(); await db.save('trackers', { id, key: id, name: name.trim(), unit: unit.trim() || null, goal: null, goal_day: null, start: null, position: n }); saved(); setOpen(false); setName(''); setUnit(''); go({ metric: id }); }); }}><h2>Track something else</h2>
    <div className="two gap"><label>Name<input maxLength={60} value={name} placeholder="Wrist, VO2 max, mood" onChange={(e) => setName(e.target.value)} /></label><label>Unit<input maxLength={12} value={unit} placeholder="cm, 1–10" onChange={(e) => setUnit(e.target.value)} /></label></div><button className="primary" disabled={!name.trim()}>Start tracking</button><button type="button" className="quiet" onClick={() => setOpen(false)}>Cancel</button></form>;
}

export const colorOf = (d: Def) => (d.key === 'weight' ? '#4C82FA' : d.key === 'rhr' ? '#F0527A' : d.key === 'fat' ? '#E07020' : d.group === 'body' ? '#1FA988' : d.key === 'water' ? '#4C82FA' : d.key === 'steps' ? '#D99A1E' : '#8B62F5');
const SPANS: [string, number][] = [['1 month', 31], ['3 months', 92], ['1 year', 366], ['All', 36500]];
export function MetricScreen({ ctx, k }: { ctx: Ctx; k: string }) {
  const b = useBody(ctx), [span, setSpan] = useState(1), [more, setMore] = useState(false); if (!b) return null;
  const d = defOf(k, b.trackers); if (!d) return <Bar title="Not found" onBack={() => ctx.back()} />;
  const u = b.unit, mine = b.readings.filter((r) => r.metric === k).sort((a, c) => c.day.localeCompare(a.day)), t = b.trackers.find((x) => x.key === k), pts = series(mine.map((r) => ({ day: r.day, value: shown(r.value, d, u) })), daysBack(today(), SPANS[span][1]));
  return <><Bar title={d.name} onBack={() => ctx.back()} />
    {mine.length > 0 && <section className="card"><div className="seg" role="group" aria-label="Period">{SPANS.map(([n], i) => <button key={n} aria-pressed={i === span} onClick={() => setSpan(i)}>{n}</button>)}</div>
      {pts.length ? <Chart points={pts} bars={false} unit={unitOf(d, u)} color={colorOf(d)} name={`${d.name} over time`} goal={t?.goal != null ? shown(t.goal, d, u) : undefined} /> : <p className="muted">Nothing in this period.</p>}</section>}
    <section className="card"><h2>{mine.length ? 'Add a new one' : 'Add your first'}</h2><Log ctx={ctx} d={d} unit={u} count={mine.length} /></section>
    <GoalCard key={`${t?.goal}-${u}`} ctx={ctx} d={d} t={t} first={mine.at(-1)} now={mine[0]} unit={u} height={b.settings.height} />
    {d.how && <section className="card"><h2>How to measure</h2><How d={d} />{d.group === 'body' && <p className="muted small">{TAPE}</p>}</section>}
    {mine.length > 0 && <section className="card"><h2>History</h2>{mine.slice(0, more ? undefined : 6).map((r) => <div className="row slim" key={r.id}><div><b>{withUnit(nice(shown(r.value, d, u)), unitOf(d, u))}</b></div><span className="muted small">{full(r.day)}</span><button className="quiet small" aria-label={`Delete ${short(r.day)}`} onClick={() => { if (confirm(`Delete ${d.name.toLowerCase()} on ${short(r.day)}?`)) void log(ctx, k, r.day, null); }}>Delete</button></div>)}{mine.length > 6 && <button className="quiet" onClick={() => setMore(!more)}>{more ? 'Show less' : `Show all ${mine.length}`}</button>}</section>}
    {d.group === 'own' && t && <button className="quiet" onClick={async () => { if (!confirm(`Stop tracking ${d.name}? Its numbers stay in your backups.`)) return; await ctx.db.remove('trackers', t.id); ctx.saved(); ctx.back(); }}>Stop tracking {d.name}</button>}</>;
}
function GoalCard({ ctx: { db, uid, saved }, d, t, now, first, unit, height }: { ctx: Ctx; d: Def; t?: Tracker; now?: Reading; first?: Reading; unit: 'kg' | 'lb'; height: number | null }) {
  const [v, set] = useState(t?.goal != null ? String(shown(t.goal, d, unit)) : ''), [by, setBy] = useState(t?.goal_day ?? ''), [open, setOpen] = useState(false), n = num(v, d.key === 'steps'), real = t?.goal != null && v === String(shown(t.goal, d, unit)) ? Number(t.goal) : into(n, d, unit), same = t?.goal != null && real === Number(t.goal);
  const low = d.key === 'weight' && !!height && !!n && bmi(real, height) < 18.5, bad = (d.key === 'steps' ? oddBig(v) : odd(v)) || real > (d.max ?? 1000000);
  const save = async (goal: number | null) => { await db.save('trackers', { id: t?.id ?? (await dayId(`${uid}:goal`, d.key)), key: d.key, name: t?.name ?? null, unit: t?.unit ?? null, position: t?.position ?? 0, goal, goal_day: goal == null ? null : by || null, start: goal == null ? null : same && t?.start != null ? t.start : same ? first?.value ?? null : now?.value ?? null, deleted: false }); saved(); setOpen(false); };
  const submit = (e: FormEvent) => { e.preventDefault(); if (n && !bad && !low) void save(real); };
  return <section className="card"><div className="head"><h2>Goal</h2>{!open && <button className="quiet" onClick={() => setOpen(true)}>{t?.goal != null ? 'Change' : 'Set a goal'}</button>}</div>
    {t?.goal != null && !open && <GoalBar d={d} t={t} now={now} first={first} unit={unit} />}{t?.goal == null && !open && <p className="muted small">Your goal shows as a dashed line on the chart.</p>}
    {open && <form className="edit" onSubmit={submit}><div className="two gap"><label>Goal{unitOf(d, unit) && `, ${unitOf(d, unit)}`}<input inputMode="decimal" value={v} onChange={(e) => set(e.target.value)} /></label><label>By (optional)<input type="date" min={by && by < today() ? undefined : today()} value={by} onChange={(e) => setBy(e.target.value)} /></label></div>
      {low && <p className="bad small" role="alert">That weight is below the healthy range for your height. Please talk to a doctor or dietitian about it first.</p>}{bad && <p className="bad small" role="alert">{odd(v) ? ODD : 'That looks too high.'}</p>}
      <button className="primary" disabled={!n || bad || low}>Save goal</button>{t?.goal != null && <button type="button" className="quiet" onClick={() => save(null)}>Remove goal</button>}<button type="button" className="quiet" onClick={() => { setOpen(false); set(t?.goal != null ? String(shown(t.goal, d, unit)) : ''); setBy(t?.goal_day ?? ''); }}>Cancel</button></form>}</section>;
}
export function GoalBar({ d, t, now, first, unit }: { d: Def; t: Tracker; now?: Reading; first?: Reading; unit: 'kg' | 'lb' }) {
  const g = shown(t.goal!, d, unit), c = now && shown(now.value, d, unit), part = now ? towards(Number(t.start ?? first?.value ?? now.value), Number(now.value), Number(t.goal)) : 0, left = c == null ? null : Math.round(Math.abs(g - c) * 10) / 10, un = unitOf(d, unit);
  return <div className="goal"><div className="head"><b>{c == null ? 'No number yet' : withUnit(nice(c), un)}</b><span className="muted small">goal {withUnit(nice(g), un)}{t.goal_day ? ` by ${full(t.goal_day)}` : ''}</span></div><span className="meter"><i style={{ width: `${part * 100}%`, background: colorOf(d) }} /></span><span className="small muted">{left == null ? 'Add your first number to start.' : part >= 1 || left === 0 ? 'Reached. Well done.' : `${/^\d/.test(un) ? left : `${left} ${un}`} to go`}</span></div>;
}
