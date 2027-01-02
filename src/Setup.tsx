import { useState } from 'react';
import { log, type Reading } from './body';
import { ageOf, usualWeight } from './Food';
import { Icon } from './icons';
import { ACTIVITY, advise, GOALS, kcalOf, LOWEST, measure, NEED, PACES, SOURCES, type Goal, type Macros, type Nutrition, type Sex } from './nutrition';
import { sumUp } from './food';
import { applies, type Meal, type MealLog } from './stats';
import { OwnSplit, SplitBar, StyleGuide } from './Styles';
import { styleOf, type Split } from './styles';
import { fromKg, num, ODD, odd, today, toKg } from './training';
import { Bar, useAll, useOnce, useSettings, type Ctx } from './ui';

const n0 = (x: number) => Math.round(x).toLocaleString('en-GB');
/** Calories and macros: suggested with every step shown, typed by hand, or taken from the meal plan. New people see it first. */
export function Setup({ ctx, welcome, style, guide }: { ctx: Ctx; welcome?: boolean; style?: string; guide?: boolean }) {
  const s = useSettings(ctx), read = useAll<Reading>(ctx.db, 'readings'), meals = useAll<Meal>(ctx.db, 'meals'), logs = useAll<MealLog>(ctx.db, 'meal_logs');
  return s.ready && read && meals && logs ? <Form ctx={ctx} s={s} read={read} meals={meals} logs={logs} welcome={welcome} style={style} guide={!!guide} /> : null;
}
type Mode = NonNullable<Nutrition['mode']>;
function Form({ ctx, s, read, meals, logs, welcome, guide, style: first }: { ctx: Ctx; guide: boolean; style?: string; s: ReturnType<typeof useSettings>; read: Reading[]; meals: Meal[]; logs: MealLog[]; welcome?: boolean }) {
  const n = s.nutrition, kg0 = usualWeight(read), str = (x?: number | null) => (x ? String(x) : ''), [mode, setMode] = useState<Mode>(first ? 'auto' : n.mode ?? (meals.length && !welcome ? 'plan' : 'auto'));
  const [f, set] = useState({ goal: n.goal, pace: n.pace, sex: n.sex, activity: n.activity, born: str(n.born), cm: str(s.height), kg: kg0 ? str(fromKg(kg0, s.unit)) : '' }), [useMine, setUseMine] = useState(!!n.measured), [style, setStyle] = useState(first ?? n.style ?? 'fit'), [split, setSplit] = useState<Split>(n.split ?? { protein: 30, carbs: 45, fat: 25 }), once = useOnce();
  const kgText = num(f.kg), kg = kg0 && kgText === fromKg(kg0, s.unit) ? kg0 : Math.round(toKg(kgText, s.unit) * 10) / 10, born = Math.round(num(f.born)), cm = num(f.cm), strange = odd(f.kg, f.cm, f.born), ready = !!(f.goal && f.sex && f.activity && born > 1900 && cm && kg && (f.goal === 'keep' || f.pace));
  const eaten = new Map<string, number>(); for (const l of logs) eaten.set(l.day, (eaten.get(l.day) ?? 0) + Number(l.kcal ?? 0));
  const m = measure(eaten, read.filter((r) => r.metric === 'weight').map((r) => ({ day: r.day, kg: Number(r.value) })), today()), measured = useMine ? m.kcal ?? n.measured ?? null : null;
  // The target follows the average of the last week, so show it with that same average once today's weight is in.
  const usual = !kg || (kg0 && kg === kg0) ? kg : usualWeight([...read.filter((r) => r.metric === 'weight' && r.day !== today()), { metric: 'weight', day: today(), value: kg } as Reading]) ?? kg;
  const work = (w: number) => advise({ goal: f.goal!, pace: f.pace ?? 0, sex: f.sex!, age: ageOf(born), cm, kg: w, activity: f.activity!, measured, style, split });
  // The safety checks look at the weight as typed. An average could hide a typo, or a weight that is too low.
  const typed = ready && !strange ? work(kg) : null, a = typed && !typed.stop ? work(usual) : typed;
  const finish = (p: Nutrition) => once(async () => { await s.set((now) => ({ nutrition: { ...now.nutrition, ...p, skipped: undefined }, ...(cm >= 50 && cm <= 260 ? { height_cm: cm } : {}) })); if (!welcome) ctx.back(); });
  const saveAuto = async () => { if (!kg0 || kg !== kg0) await log(ctx, 'weight', today(), kg); await finish({ mode: 'auto', goal: f.goal, pace: f.pace, sex: f.sex, born, activity: f.activity, measured, style, split: style === 'own' ? split : null }); };
  const goal = (g: Goal) => set({ ...f, goal: g, pace: PACES[g][g === 'lose' ? 1 : 0]?.[0] ?? 0 });
  const pick = <T,>(l: readonly (readonly [T, string, string])[], at: T | undefined, on: (v: T) => void, label: string) => <div className="options" role="radiogroup" aria-label={label}>{l.map(([v, t, d]) => <button type="button" role="radio" aria-checked={v === at} key={t} onClick={() => on(v)}><b>{t}</b><span className="small">{d}</span></button>)}</div>;
  const chosen = styleOf(style);
  if (guide) return <StyleGuide now={style} back={() => ctx.back()} pick={(k) => { setStyle(k); ctx.back(); }} />;
  return <>
    {welcome ? <><h1>Welcome to Gradus</h1><p className="muted">A few questions, so your calories and macros fit you. You can change everything later.</p></> : <Bar title="Calories and macros" onBack={() => ctx.back()} />}
    <div className="seg big" role="group" aria-label="Where your target comes from">{([['auto', 'Suggest'], ['manual', 'Type it in'], ...(meals.length ? [['plan', 'Meal plan']] : [])] as [Mode, string][]).map(([k, t]) => <button key={k} aria-pressed={k === mode} onClick={() => setMode(k)}>{t}</button>)}</div>
    {mode === 'auto' && <>
      <section className="card"><h2>What’s your goal?</h2>{pick(GOALS, f.goal, goal, 'Goal')}{f.goal && PACES[f.goal].length > 0 && <><b className="small">How fast?</b>{pick(PACES[f.goal], f.pace, (pace) => set({ ...f, pace }), 'Pace')}</>}</section>
      <section className="card"><h2>About you</h2><div className="two gap"><label>Height, cm<input inputMode="decimal" value={f.cm} onChange={(e) => set({ ...f, cm: e.target.value })} /></label><label>Weight, {s.unit}<input inputMode="decimal" value={f.kg} onChange={(e) => set({ ...f, kg: e.target.value })} /></label></div>{strange && <p className="bad small" role="alert">{ODD}</p>}{welcome && <button type="button" className="quiet" onClick={() => { const u = s.unit === 'kg' ? 'lb' : 'kg'; if (kgText) set({ ...f, kg: String(Math.round(fromKg(toKg(kgText, s.unit), u) * 10) / 10) }); void s.set({ unit: u }); }}>Use {s.unit === 'kg' ? 'pounds' : 'kilos'} instead</button>}<label>Year you were born<input inputMode="numeric" maxLength={4} value={f.born} onChange={(e) => set({ ...f, born: e.target.value })} /></label>{!!f.born.trim() && f.born.trim().length < 4 && <p className="muted small">All four digits, like 1990.</p>}
        <b className="small">Sex, for the formula</b><div className="chips light" role="group" aria-label="Sex">{([['male', 'Male'], ['female', 'Female'], ['other', 'Rather not say']] as [Sex, string][]).map(([k, t]) => <button type="button" key={k} aria-pressed={k === f.sex} onClick={() => set({ ...f, sex: k })}>{t}</button>)}</div></section>
      <section className="card"><h2>How active are you?</h2>{pick(ACTIVITY, f.activity, (activity) => set({ ...f, activity }), 'Activity')}</section>
      <section className="card"><h2>How do you like to eat?</h2><div className="seg" role="group" aria-label="Eating style">{([[false, 'A known style'], [true, 'My own split']] as const).map(([own, t]) => <button key={t} type="button" aria-pressed={own === (style === 'own')} onClick={() => setStyle(own ? 'own' : 'fit')}>{t}</button>)}</div>
        {style === 'own' ? <OwnSplit v={split} set={setSplit} /> : chosen && <><div><b>{chosen.name}</b><p className="muted small">{chosen.aim}</p></div>{chosen.split ? <SplitBar s={chosen.split} /> : <p className="small">Protein by your body weight, 30% fat, the rest carbs</p>}</>}
        <button type="button" className="second" onClick={() => ctx.go(welcome ? { step: 'guide' } : { food: 'targets', slot: first, step: 'guide' })}>Compare styles and the research</button></section>
      {!welcome && <section className="card"><h2>Your real number</h2>{m.kcal ? <><p>Over the last {m.span} days you ate about {n0(m.eaten!)} kcal a day and your weight changed by {m.perWeek} kg a week. So you burn about <b>{n0(m.kcal)} kcal</b> a day.</p><p className="muted small">What you ate {m.perWeek! <= 0 ? 'plus' : 'minus'} {Math.abs(m.perWeek!)} kg × 7,700 kcal ÷ 7. It’s only as good as your food log. <Src k="measured" /></p>
        <button type="button" className="row tap tick" role="checkbox" aria-checked={useMine} onClick={() => setUseMine(!useMine)}><span className="check">{useMine && <Icon name="check" size={18} />}</span><div><b>Use this instead of the formula</b></div></button></>
        : <><p className="muted">A formula can only guess. After about {NEED.span} days of weigh-ins and food, Gradus can work out what you really burn.</p><div className="four"><span><b>{Math.min(m.span, NEED.span)}/{NEED.span}</b><span className="muted small">days apart</span></span><span><b>{Math.min(m.days, NEED.days)}/{NEED.days}</b><span className="muted small">food days</span></span><span><b>{Math.min(m.weighIns, NEED.weighIns)}/{NEED.weighIns}</b><span className="muted small">weigh-ins</span></span></div></>}</section>}
      {a?.target && Math.abs(usual - kg) > 0.05 && <p className="muted small center">Worked out with {fromKg(usual, s.unit)} {s.unit}, your average of the last week, so one weigh-in doesn’t move it much.</p>}
      {a?.stop && <section className="card"><p role="alert">{a.stop}</p></section>}
      {a?.target ? <><section className="card result"><span>Your daily target</span><b className="d">{n0(a.target.kcal)} <small>kcal</small></b><div className="four"><span><b>{a.target.protein} g</b><span className="small">protein</span></span><span><b>{a.target.carbs} g</b><span className="small">carbs</span></span><span><b>{a.target.fat} g</b><span className="small">fat</span></span></div>{a.cautions?.map((x) => <p className="warn small" key={x}>{x}</p>)}<button className="primary" onClick={saveAuto}>Use this target</button></section>
        <details className="card" open={!welcome}><summary><h2>How it’s worked out</h2></summary>{a.lines.map((l) => <div className="calc" key={l.title}><div className="head"><b>{l.title}</b><b>{l.result}</b></div><p className="small sum">{l.sum}</p><p className="muted small">{l.why} {l.source && <Src k={l.source} />}</p></div>)}<p className="muted small">It follows your weight as you log it. A starting point for healthy adults, not medical advice. If you’re pregnant, breastfeeding, or have a health condition or a history of an eating disorder, get your numbers from a doctor or dietitian instead.</p></details></>
        : !a && <p className="muted small center">Answer the questions above to see your target.</p>}
    </>}
    {mode === 'manual' && <Manual n={n} save={(train, rest) => finish({ mode: 'manual', train, rest })} />}
    {mode === 'plan' && <section className="card"><h2>Follow my meal plan</h2><p className="muted">Your target is simply what’s on the menu that day.</p>{([['Training day', true], ['Rest day', false]] as const).map(([t, train]) => { const x = sumUp(meals.filter((k) => applies(k, { train, workoutId: null }))); return <div key={t}><b>{t}: {n0(x.kcal)} kcal</b><p className="muted small">{x.protein} g protein, {x.carbs} g carbs, {x.fat} g fat</p></div>; })}<button className="primary" onClick={() => finish({ mode: 'plan' })}>Use my meal plan</button></section>}
    {welcome && <button className="quiet" onClick={() => s.set((now) => ({ nutrition: { ...now.nutrition, skipped: true } }))}>Skip for now</button>}
  </>;
}
const Src = ({ k }: { k: keyof typeof SOURCES }) => <a href={SOURCES[k][1]} target="_blank" rel="noreferrer" title={SOURCES[k][0]}>Source: {SOURCES[k][0]}</a>;
function Manual({ n, save }: { n: Nutrition; save: (t: Macros, r: Macros | null) => void }) {
  const str = (m?: Macros | null) => ({ protein: m ? String(m.protein) : '', carbs: m ? String(m.carbs) : '', fat: m ? String(m.fat) : '' }), [t, setT] = useState(str(n.train)), [r, setR] = useState(str(n.rest)), [two, setTwo] = useState(!!n.rest);
  const val = (x: typeof t): Macros => ({ protein: Math.min(Math.round(num(x.protein)), 1000), carbs: Math.min(Math.round(num(x.carbs)), 2000), fat: Math.min(Math.round(num(x.fat)), 1000) }), low = (x: typeof t) => kcalOf(val(x)) < LOWEST, full = (x: typeof t) => Object.values(x).every((v) => v.trim()), strange = odd(...Object.values(t), ...(two ? Object.values(r) : []));
  const part = (title: string, x: typeof t, set: (x: typeof t) => void) => <div className="edit"><h2>{title}</h2><div className="three">{([['protein', 'Protein, g'], ['carbs', 'Carbs, g'], ['fat', 'Fat, g']] as const).map(([k, l]) => <label key={k}>{l}<input inputMode="numeric" value={x[k]} onChange={(e) => set({ ...x, [k]: e.target.value })} /></label>)}</div>{full(x) && <p><b>{n0(kcalOf(val(x)))} kcal</b> <span className="muted small">4 per gram of protein and carbs, 9 per gram of fat</span></p>}{full(x) && low(x) && <p className="bad small" role="alert">That’s under {n0(LOWEST)} kcal a day. Eating that little is only safe with a doctor’s help, so Gradus doesn’t set it as a target.</p>}</div>;
  return <form className="card" onSubmit={(e) => { e.preventDefault(); save(val(t), two ? val(r) : null); }}>{part(two ? 'Training days' : 'Every day', t, setT)}
    <button type="button" className="row tap tick" role="checkbox" aria-checked={two} onClick={() => { setTwo(!two); if (!two && !full(r)) setR(t); }}><span className="check">{two && <Icon name="check" size={18} />}</span><div><b>Different on rest days</b></div></button>{two && part('Rest days', r, setR)}
    {strange && <p className="bad small" role="alert">{ODD}</p>}<button className="primary" disabled={strange || !full(t) || low(t) || (two && (!full(r) || low(r)))}>Use these macros</button></form>;
}
