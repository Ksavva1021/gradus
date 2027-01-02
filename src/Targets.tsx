import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { addTo, cardioMinutes, log, type Activity, type Reading } from './body';
import { Icon, type IconName } from './icons';
import { isTraining, type DayInfo } from './schedule';
import { num, ODD, odd, oddBig, type Session, type SetRow } from './training';
import { useSettings, type Ctx } from './ui';

const n = (x: number) => x.toLocaleString('en-GB', { maximumFractionDigits: 2 });
function Ring({ part, icon }: { part: number; icon: IconName }) {
  const r = 23, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, part));
  return <span className="ring"><svg width="56" height="56" viewBox="0 0 56 56" aria-hidden><circle cx="28" cy="28" r={r} fill="none" stroke="#ffffff1c" strokeWidth="6" />{p > 0 && <circle cx="28" cy="28" r={r} fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${c * p} ${c}`} transform="rotate(-90 28 28)" />}</svg><Icon name={p >= 1 ? 'check' : icon} size={20} /></span>;
}

function useTotals({ db }: Ctx, day: string) {
  const d = useLiveQuery(async () => {
    const live = <T extends { deleted: boolean }>(l: T[]) => l.filter((x) => !x.deleted), on = (t: 'readings' | 'activities' | 'sessions') => db.rows(t).where('day').equals(day).toArray();
    const ses = live((await on('sessions')) as unknown as Session[]).filter((x) => !x.imported), sets = live(await db.rows<SetRow>('sets').where('session_id').anyOf(ses.map((x) => x.id)).toArray());
    return { read: live((await on('readings')) as unknown as Reading[]), acts: live((await on('activities')) as unknown as Activity[]), sets };
  }, [db, day]);
  const val = (k: string) => Number(d?.read.find((r) => r.metric === k)?.value ?? 0);
  return d && { steps: val('steps'), water: val('water'), cardio: cardioMinutes(d.acts, d.sets) };
}
/** "2/4": how many of the targets you set are reached. */
export function useTargetCount(ctx: Ctx, day: string, info?: DayInfo) {
  const d = useTotals(ctx, day), { targets: t } = useSettings(ctx); if (!d) return undefined;
  const l = [t.steps && d.steps >= t.steps, t.cardio && d.cardio >= t.cardio, t.water && d.water >= t.water].filter((x) => typeof x === 'boolean');
  if (isTraining(info) || info?.label === 'done') l.push(info?.label === 'done');
  return l.length ? `${l.filter(Boolean).length}/${l.length}` : undefined;
}
/** Steps, cardio, workout and water for one day. */
export function Targets({ ctx, day, info }: { ctx: Ctx; day: string; info?: DayInfo }) {
  const { go } = ctx, s = useSettings(ctx), [open, setOpen] = useState<'steps' | 'water' | null>(null), [v, setV] = useState(''), d = useTotals(ctx, day);
  if (!d || !s.ready) return null;
  const { steps, water, cardio } = d, t = s.targets;
  const done = info?.label === 'done', train = isTraining(info);
  const x = open === 'water' ? Math.round(num(v) * 1000) : Math.round(num(v, true)), bad = (open === 'water' ? odd(v) : oddBig(v)) ? ODD : open === 'water' && x > 20000 ? 'That’s in litres. For half a litre, type 0.5.' : open === 'steps' && x > 200000 ? 'That looks too high. Check the number.' : '';
  const save = (e: FormEvent) => { e.preventDefault(); if (bad) return; void log(ctx, open!, day, x > 0 ? x : null); setOpen(null); };
  const edit = (k: 'steps' | 'water') => { setOpen(open === k ? null : k); setV(k === 'steps' ? (steps ? String(steps) : '') : water ? String(water / 1000) : ''); };
  return (
    <section className="targets" aria-label="Daily targets">
      <button className="target steps" onClick={() => edit('steps')} aria-expanded={open === 'steps'}><Ring part={t.steps ? steps / t.steps : steps ? 1 : 0} icon="walk" /><span><b>{n(steps)}</b><span className="small muted">{t.steps ? `of ${n(t.steps)} steps` : 'steps'}</span></span></button>
      <button className="target cardio" onClick={() => go({ activity: 'new', day, slot: 'cardio' })}><Ring part={t.cardio ? cardio / t.cardio : cardio ? 1 : 0} icon="cardio" /><span><b>{cardio} min</b><span className="small muted">{t.cardio ? `of ${t.cardio} cardio` : 'cardio'}</span></span></button>
      <div className="target gym"><Ring part={done ? 1 : 0} icon={train || done ? 'weight' : 'moon'} /><span><b>{done ? 'Done' : train ? 'To do' : info?.label === 'missed' ? 'Missed' : 'Off'}</b><span className="small muted">workout</span></span></div>
      <button className="target water" onClick={() => edit('water')} aria-expanded={open === 'water'}><Ring part={t.water ? water / t.water : water ? 1 : 0} icon="water" /><span><b>{n(water / 1000)} L</b><span className="small muted">{t.water ? `of ${n(t.water / 1000)} L water` : 'water'}</span></span></button>
      {open && <form className="wide edit" onSubmit={save}>
        {open === 'water' && <div className="chips">{[250, 330, 500, 750].map((x) => <button type="button" key={x} onClick={async () => setV(String((await addTo(ctx, 'water', day, x, 20000)) / 1000))}>+{x} ml</button>)}</div>}
        <label>{open === 'steps' ? 'Steps for the whole day' : 'Litres for the whole day'}<input autoFocus={open === 'steps'} inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} /></label>{bad && <p className="bad small" role="alert">{bad}</p>}<button className="primary" disabled={!!bad}>Save</button></form>}
    </section>
  );
}
