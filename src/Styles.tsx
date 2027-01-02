import { useState } from 'react';
import { Icon } from './icons';
import { BIG_PICTURE, STYLES, type Split, type Style } from './styles';
import { Bar, useSettings, type Ctx } from './ui';

const PARTS = [['protein', 'Protein', '#FFC44A'], ['carbs', 'Carbs', '#6FC3FF'], ['fat', 'Fat', '#B79BFF']] as const;
export const SplitBar = ({ s }: { s: Split }) => <div className="split" role="img" aria-label={`${s.protein}% protein, ${s.carbs}% carbs, ${s.fat}% fat`}><div>{PARTS.map(([k, , c]) => <i key={k} style={{ width: `${s[k]}%`, background: c }} />)}</div><p>{PARTS.map(([k, t, c]) => <span key={k} className="small"><i style={{ background: c }} />{t} <b>{s[k]}%</b></span>)}</p></div>;
const Link = ({ to }: { to: [string, string] }) => <a className="small" href={to[1]} target="_blank" rel="noreferrer">{to[0]}</a>;

/** What each way of eating tries to do, what research found, and who should be careful. */
export function StyleGuide({ now, pick, back }: { now?: string; pick: (key: string) => void; back: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return <><Bar title="Eating styles" onBack={() => back()} />
    <section className="card big"><h2>What matters most</h2><ol className="how">{BIG_PICTURE.map((b) => <li key={b.text}>{b.text} {b.source && <Link to={b.source} />}</li>)}</ol></section>
    {STYLES.map((s) => <One key={s.key} s={s} on={s.key === (now ?? 'fit')} open={open === s.key} flip={() => setOpen(open === s.key ? null : s.key)} pick={() => pick(s.key)} />)}
    <p className="muted small">Written for healthy adults, from the studies linked here. It isn’t medical advice. If you’re pregnant, have a health condition, or have had an eating disorder, choose together with a doctor or dietitian.</p></>;
}
function One({ s, on, open, flip, pick }: { s: Style; on: boolean; open: boolean; flip: () => void; pick: () => void }) {
  return <section className={`card style${on ? ' on' : ''}`}><button className="stylehead" aria-expanded={open} onClick={flip}><span><h2>{s.name}</h2><span className="muted small">{s.tag}</span></span>{on ? <span className="up small">Yours</span> : null}<Icon name={open ? 'up' : 'down'} size={20} /></button>
    {s.split ? <SplitBar s={s.split} /> : <p className="small">Protein by your body weight, 30% fat, the rest carbs</p>}
    {open && <div className="learn"><div><h3>What it tries to do</h3><p>{s.aim}</p></div><div><h3>How it works</h3><p>{s.idea}</p></div><div><h3>What research says</h3><ul>{s.research.map((x) => <li key={x}>{x}</li>)}</ul></div>{s.care.length > 0 && <div><h3>Watch out for</h3><ul>{s.care.map((x) => <li key={x}>{x}</li>)}</ul></div>}<div><h3>Read more</h3><p className="links">{s.sources.map((x) => <Link key={x[1]} to={x} />)}</p></div>{!on && <button className="primary" onClick={pick}>Use {s.name}</button>}</div>}</section>;
}
/** Opened from the Food page: choosing one goes on to the target, where it can be checked before saving. */
export function StylesScreen({ ctx }: { ctx: Ctx }) {
  const s = useSettings(ctx); if (!s.ready) return null;
  return <StyleGuide now={s.nutrition.mode === 'auto' ? s.nutrition.style ?? 'fit' : '-'} back={ctx.back} pick={(style) => ctx.go({ food: 'targets', slot: style }, true)} />;
}
const FIT = [5, 80] as const;
/** Three sliders that always add up to 100. Moving one takes from the other two in proportion. */
export function OwnSplit({ v, set }: { v: Split; set: (s: Split) => void }) {
  const move = (k: keyof Split, to: number) => {
    const [a, b] = (['protein', 'carbs', 'fat'] as const).filter((x) => x !== k), rest = 100 - to, sum = v[a] + v[b] || 1; let x = Math.round((v[a] / sum) * rest / 5) * 5; x = Math.max(FIT[0], Math.min(rest - FIT[0], x));
    set({ ...v, [k]: to, [a]: x, [b]: rest - x } as Split);
  };
  return <div className="edit"><SplitBar s={v} />{PARTS.map(([k, t, c]) => <label key={k}><span className="head"><span>{t}</span><b style={{ color: 'var(--ink)' }}>{v[k]}%</b></span><input type="range" min={FIT[0]} max={FIT[1]} step={5} value={v[k]} style={{ accentColor: c }} aria-label={`${t}, percent of calories`} onChange={(e) => move(k, Number(e.target.value))} /></label>)}</div>;
}
