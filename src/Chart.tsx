import { useEffect, useRef, useState } from 'react';
import type { Point } from './stats';

const nice = (x: number) => { const p = 10 ** Math.floor(Math.log10(x || 1)), f = x / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };
export const show = (n: number) => n.toLocaleString('en-GB', { maximumFractionDigits: 2 });

/** One series. Tap or hover a week and its number appears in the headline above. */
export function Chart({ points, bars, unit, color, goal, name, note, height = 190 }: { points: Point[]; bars: boolean; unit: string; color: string; goal?: number; name: string; note?: (i: number) => string | undefined; height?: number }) {
  const box = useRef<HTMLDivElement>(null), [w, setW] = useState(320), [sel, setSel] = useState<number | null>(null);
  useEffect(() => { const el = box.current!; const r = new ResizeObserver(() => { if (el.clientWidth > 40) setW(el.clientWidth); }); r.observe(el); if (el.clientWidth > 40) setW(el.clientWidth); return () => r.disconnect(); }, []);
  useEffect(() => setSel(null), [points.length, name]);
  const values = points.flatMap((p) => (p.value == null ? [] : [p.value]));
  const lastIdx = points.reduce((a, p, i) => (p.value == null ? a : i), 0), at = Math.min(sel ?? lastIdx, points.length - 1), cur = points[at];
  let lo = bars ? 0 : Math.min(...values, goal ?? Infinity), hi = values.length || goal ? Math.max(...values, goal ?? 0, 0) : 3;
  if (!bars) { const pad = Math.max((hi - lo) * 0.25, hi * 0.05, 1); lo = Math.max(0, lo - pad); hi += pad; }
  if (!Number.isFinite(lo)) lo = 0;
  const step = nice((hi - lo || 1) / 3); lo = Math.floor(lo / step) * step; hi = Math.max(Math.ceil(hi / step) * step, lo + step);
  const ticks: number[] = []; for (let t = lo; t <= hi + step / 1e3; t += step) ticks.push(t);
  const L = 8 + Math.max(...ticks.map((t) => show(t).length)) * 7.5, B = 26, T = 10, iw = w - L - 6, ih = height - B - T, slot = iw / points.length;
  const t0 = points[0]?.at, t1 = points.at(-1)?.at, dated = t0 != null && t1 != null && t1 > t0, edge = dated ? 12 : slot / 2;
  const x = (i: number) => (dated ? L + edge + ((points[i].at! - t0) / (t1 - t0)) * (iw - 2 * edge) : L + slot * (i + 0.5)), y = (v: number) => T + ih - ((v - lo) / (hi - lo)) * ih;
  // The strip each point owns runs halfway to its neighbours. Labels skip along until there's room.
  const from = (i: number) => (i ? (x(i - 1) + x(i)) / 2 : L), to = (i: number) => (i < points.length - 1 ? (x(i) + x(i + 1)) / 2 : w - 6);
  const every = Math.ceil(points.length / Math.max(2, Math.floor(iw / 62))), labels = new Set<number>(); let edgeAt = Infinity;
  for (let i = points.length - 1; i >= 0; i--) if (dated ? edgeAt - x(i) >= 54 : (points.length - 1 - i) % every === 0) { labels.add(i); edgeAt = x(i); }
  const bw = Math.min(28, Math.max(3, slot - 4));
  const line = points.map((p, i) => [i, p.value] as const).filter((p): p is readonly [number, number] => p[1] != null);
  return (
    <div className="chart">
      <div className="now-at" aria-live="polite"><b className="d">{cur?.value == null ? 'No data' : unit === 'level' ? `Level ${show(cur.value)}` : <>{show(cur.value)} <small>{/^\d/.test(unit) ? `(${unit})` : unit}</small></>}</b><span className="muted small">{cur?.long}{note?.(at) ? `, ${note(at)}` : ''}</span></div>
      <div ref={box} onPointerLeave={(e) => e.pointerType === 'mouse' && setSel(null)}>
        <svg width={w} height={height} role="group" aria-label={name}>
          {ticks.map((t) => <g key={t}><line x1={L} x2={w - 6} y1={y(t)} y2={y(t)} stroke="#ffffff14" /><text x={L - 8} y={y(t) + 4} textAnchor="end">{show(t)}</text></g>)}
          {goal != null && <line x1={L} x2={w - 6} y1={y(goal)} y2={y(goal)} stroke="#F5F7FA" strokeWidth={1.5} strokeDasharray="4 4" />}
          {!bars && cur && <line x1={x(at)} x2={x(at)} y1={T} y2={T + ih} stroke="#ffffff40" />}
          {bars ? line.map(([i, v]) => v > 0 && <path key={i} fill={color} opacity={i === at || sel === null ? 1 : 0.5} d={(() => { const h = y(lo) - y(v), r = Math.min(4, h, bw / 2), l = x(i) - bw / 2; return `M${l} ${y(lo)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`; })()} />)
            : <><polyline fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" points={line.map(([i, v]) => `${x(i)},${y(v)}`).join(' ')} />{line.map(([i, v]) => <circle key={i} cx={x(i)} cy={y(v)} r={i === at ? 6 : 4} fill={color} stroke="#1A1D24" strokeWidth={2} />)}</>}
          {points.map((p, i) => labels.has(i) && <text key={i} x={Math.max(20, Math.min(x(i), w - 20))} y={height - 6} textAnchor="middle" className={i === at ? 'on' : ''}>{p.label}</text>)}
          {points.map((p, i) => <rect key={i} x={from(i)} y={0} width={Math.max(0, to(i) - from(i))} height={height} fill="transparent" tabIndex={0} role="button" aria-label={`${p.long}: ${p.value == null ? 'no data' : `${show(p.value)} ${unit}`}`} onPointerEnter={() => setSel(i)} onClick={() => setSel(i)} onFocus={() => setSel(i)} />)}
        </svg>
      </div>
    </div>
  );
}
