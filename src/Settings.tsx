import { NewPassword, problem } from './password';
import { useRef, useState, type FormEvent } from 'react';
import { sb } from './auth';
import { give, lastBackup, restoreBackup, saveBackup, setsCsv } from './backup';
import type { Unit } from './db';
import { Icon } from './icons';
import { useSessions, useSettings, type Ctx } from './ui';

const when = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

export function Settings({ ctx, email, out }: { ctx: Ctx; email: string; out: () => void }) {
  const s = useSettings(ctx), file = useRef<HTMLInputElement>(null), [msg, setMsg] = useState<{ bad?: boolean; text: string } | null>(null), [last, setLast] = useState(lastBackup);
  const run = async (f: () => Promise<string | null>) => { setMsg(null); try { const t = await f(); if (t) setMsg({ text: t }); } catch (e) { setMsg({ bad: true, text: (e as Error).name === 'NotAllowedError' ? 'The phone didn’t allow that. Please try again.' : (e as Error).message }); } setLast(lastBackup()); };
  const restore = (f: File) => run(async () => {
    const n = await restoreBackup(ctx.db, ctx.uid, await f.text(), () => confirm('Put everything in this backup back as it was? Changes you made to those entries since then are undone. Newer workouts and meals stay.')); ctx.saved();
    return n === null ? null : n ? `Restored ${n} ${n === 1 ? 'entry' : 'entries'}.` : 'Everything in that backup is already here.';
  });
  return (
    <div className="cols"><div>
      <section className="card"><div className="head"><h2>Weight unit</h2><div className="units" role="group" aria-label="Weight unit">{(['kg', 'lb'] as Unit[]).map((u) => <button key={u} aria-pressed={u === s.unit} onClick={() => s.set({ unit: u })}>{u}</button>)}</div></div><p className="muted small">You can also switch a single exercise while you log it.</p></section>
      <button className="card link" onClick={() => ctx.go({ intro: 1, step: 'hello' })}><div><h2>Go through the introduction again</h2><p className="muted small">Your answers are filled in. Nothing changes until the last screen.</p></div><Icon name="change" size={26} /></button>
      <section className="card"><h2>Backup</h2><p className="muted small">{last ? `Last backup from this device: ${when(last)}.` : 'No backup from this device yet.'} Your data already syncs to the cloud. A backup is your own extra copy.</p>
        <button className="primary" onClick={() => run(async () => ((await saveBackup(ctx.db, ctx.uid)) ? 'Backup saved.' : null))}>Save a backup</button>
        <button className="second" onClick={() => run(async () => { await give('gradus-workouts.csv', await setsCsv(ctx.db), 'text/csv'); return null; })}>Export workouts for Excel</button>
        <button className="quiet" onClick={() => file.current?.click()}>Restore from a backup</button>
        <input ref={file} type="file" accept=".json,application/json" hidden aria-label="Backup file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void restore(f); }} />
        {msg && <p role="status" className={msg.bad ? 'bad' : ''}>{msg.text}</p>}</section>
    </div><div>
      <Password email={email} />
      <section className="card"><p><span className="muted small">Logged in as</span><br />{email}</p><button className="quiet" onClick={out}>Log out</button></section>
    </div></div>
  );
}

function Password({ email }: { email: string }) {
  const [open, setOpen] = useState(false), [old, setOld] = useState(''), [pw, setPw] = useState(''), [msg, setMsg] = useState<{ bad?: boolean; text: string } | null>(null), [busy, setBusy] = useState(false);
  const go = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    const fail = (m: string) => { setBusy(false); setMsg({ bad: true, text: /fetch|network|load failed|session/i.test(m) ? 'You need a connection to change your password.' : /invalid login/i.test(m) ? 'Your current password isn’t right.' : /different from the old/i.test(m) ? 'That’s your current password. Choose a new one.' : m }); };
    const wrong = await problem(pw); if (wrong) return fail(wrong);
    // Someone holding an unlocked phone shouldn't be able to take over the account.
    const check = await sb.auth.signInWithPassword({ email, password: old }); if (check.error) return fail(check.error.message);
    const { error } = await sb.auth.updateUser({ password: pw, current_password: old }); if (error) return fail(error.message);
    await sb.auth.signOut({ scope: 'others' });
    setBusy(false); setOld(''); setPw(''); setOpen(false); setMsg({ text: 'Password changed. Your other devices will ask you to log in again.' });
  };
  return <section className="card"><h2>Password</h2>{open ? <form className="edit" onSubmit={go}><label>Current password<input type="password" autoComplete="current-password" required value={old} onChange={(e) => setOld(e.target.value)} /></label><NewPassword value={pw} set={setPw} /><button className="primary" disabled={busy}>{busy ? 'One moment' : 'Save password'}</button><button type="button" className="quiet" onClick={() => { setOpen(false); setOld(''); setPw(''); setMsg(null); }}>Cancel</button></form>
    : <button className="second" onClick={() => { setOpen(true); setMsg(null); }}>Change password</button>}{msg && <p role="status" className={msg.bad ? 'bad' : ''}>{msg.text}</p>}</section>;
}

const DAY = 864e5;
/** The free database keeps no backups of its own, so ask once a month. */
export function BackupReminder({ ctx }: { ctx: Ctx }) {
  const [bad, setBad] = useState(false);
  const sessions = useSessions(ctx.db), [hide, setHide] = useState(() => { try { return Date.now() < Number(localStorage.getItem('gradus-snooze') ?? 0); } catch { return false; } });
  const first = sessions?.filter((s) => !s.imported && s.finished_at).map((s) => s.started_at).sort()[0], since = lastBackup() ?? first;
  if (hide || !since || Date.now() - Date.parse(since) < 30 * DAY) return null;
  return <section className="card"><b>Time for a backup</b><p className="muted small">Your last one is over a month old, or you haven’t made one yet.</p><div className="two gap"><button className="second" onClick={async () => { setBad(false); try { if (await saveBackup(ctx.db, ctx.uid)) setHide(true); } catch { setBad(true); } }}>Save a backup</button><button className="quiet" onClick={() => { try { localStorage.setItem('gradus-snooze', String(Date.now() + 7 * DAY)); } catch { /* asks again next time */ } setHide(true); }}>Later</button></div>{bad && <p className="bad small" role="alert">That didn’t work. Try again, or save it from Profile on a computer.</p>}</section>;
}
