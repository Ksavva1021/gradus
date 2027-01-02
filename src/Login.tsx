import { useEffect, useState, type FormEvent } from 'react';
import { linkError, logOut, sb } from './auth';
import { Icon } from './icons';
import bg from './img/login.jpg';
import mark from './img/mark.svg';
import { NewPassword, problem } from './password';

const friendly = (m: string) =>
  /invalid login/i.test(m) ? 'That email and password don’t match.'
  : /fetch|network|load failed/i.test(m) ? 'No connection. You need one the first time you log in.'
  : /rate limit|security purposes/i.test(m) ? 'Too many tries. Wait a minute and try again.'
  : /different from the old/i.test(m) ? 'That’s your old password. Choose a new one.'
  : /expired|invalid/i.test(m) ? 'That code is wrong or too old. Check it, or ask for a new one.'
  : m;

/** An iPhone in the browser. The installed app opens full screen and keeps its data for good. */
const toInstall = () => /iPhone|iPad/.test(navigator.userAgent) && !(navigator as { standalone?: boolean }).standalone;
// Reading the email can make the phone close this app, so remember that a code was asked for.
const ASKED = 'gradus-asked', waitingFor = () => { try { const x = JSON.parse(localStorage.getItem(ASKED) ?? 'null'); return x && Date.now() - x.at < 36e5 ? String(x.email) : ''; } catch { return ''; } }; // codes work for an hour

export function Login({ setPassword, ended, email: known, onDone, onSaved }: { setPassword: boolean; ended: string; email?: string; onDone: () => void; onSaved: () => void }) {
  const [email, setEmail] = useState(waitingFor), [pw, setPw] = useState(''), [busy, setBusy] = useState(false), [asked, ask] = useState(!!waitingFor()), [code, setCode] = useState(''), [wait, setWait] = useState(false);
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(linkError ? { bad: true, text: 'That link has expired or was already used. Ask for a new one.' } : null);
  const setAsked = (on: boolean) => { ask(on); try { if (on) localStorage.setItem(ASKED, JSON.stringify({ email: email.trim(), at: Date.now() })); else localStorage.removeItem(ASKED); } catch { /* only matters when reopening */ } };
  const go = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    if (!setPassword) {
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: pw }); setBusy(false);
      return error ? setMsg({ bad: true, text: friendly(error.message) }) : onDone();
    }
    const wrong = await problem(pw), error = wrong ? null : (await sb.auth.updateUser({ password: pw })).error;
    if (wrong || error) { setBusy(false); return setMsg({ bad: true, text: wrong ?? friendly(error!.message) }); }
    await logOut('global'); // ends every login, including any an attacker may hold
    setBusy(false); setEmail(known ?? ''); setPw(''); setCode(''); setAsked(false); setMsg({ bad: false, text: 'Password saved. Log in with it. Your other devices will ask for it too.' }); onSaved();
  };
  useEffect(() => { if (ended) { setEmail(ended); setMsg({ bad: false, text: 'This device was logged out. Log in again to carry on.' }); } }, [ended]);
  useEffect(() => { if (!wait) return; const t = setTimeout(() => setWait(false), 60_000); return () => clearTimeout(t); }, [wait]);
  const forgot = async () => {
    if (!email.trim()) return setMsg({ bad: true, text: 'Type your email first, then tap this again.' });
    if (busy) return; setBusy(true); const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + import.meta.env.BASE_URL }); setBusy(false);
    if (error && /fetch|network|load failed/i.test(error.message)) return setMsg({ bad: true, text: 'You need a connection to reset your password.' });
    // Any other problem gets the same answer, so nobody can find out who has an account.
    setAsked(true); setWait(true); setMsg({ bad: false, text: 'If that email has an account, a code is on its way. Nothing after a few minutes? Check your spam folder, or ask the person who invited you.' });
  };
  // Typing a code keeps people inside the installed app. A link would open in the browser instead.
  const check = async (e: FormEvent) => { e.preventDefault(); setBusy(true); setMsg(null); const { error } = await sb.auth.verifyOtp({ email: email.trim(), token: code.replace(/\s/g, ''), type: 'recovery' }); setBusy(false); if (error) setMsg({ bad: true, text: friendly(error.message) }); else setAsked(false); };
  if (asked && !setPassword) return <div className="login" style={{ backgroundImage: `url(${bg})` }}><form onSubmit={check}><img className="mark" src={mark} alt="" /><h1>Check your email</h1>{msg && <p role="alert" className={msg.bad ? 'bad' : 'muted'}>{msg.text}</p>}
    <label>Code from the email<input inputMode="numeric" autoComplete="one-time-code" maxLength={12} required value={code} onChange={(e) => setCode(e.target.value)} /></label><button className="primary" disabled={busy || code.trim().length < 6}>{busy ? 'One moment' : 'Continue'}</button><button type="button" className="quiet" disabled={wait} onClick={forgot}>{wait ? 'You can ask again in a minute' : 'Send it again'}</button><button type="button" className="quiet" onClick={() => { setAsked(false); setMsg(null); }}>Back to log in</button></form></div>;
  return (
    <div className="login" style={{ backgroundImage: `url(${bg})` }}>
      <form onSubmit={go}>
        <img className="mark" src={mark} alt="" />
        <h1>Gradus</h1>
        <p className="muted">{setPassword ? 'Choose a password to continue.' : 'Step by step, week by week.'}</p>
        {!setPassword && <label>Email<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>}
        {setPassword ? <NewPassword value={pw} set={setPw} /> : <label>Password<input type="password" autoComplete="current-password" required value={pw} onChange={(e) => setPw(e.target.value)} /></label>}
        {msg && <p role="alert" className={msg.bad ? 'bad' : 'muted'}>{msg.text}</p>}
        <button className="primary" disabled={busy}>{busy ? 'One moment' : setPassword ? 'Save password' : 'Log in'}</button>
        {!setPassword && <button type="button" className="quiet" disabled={busy} onClick={forgot}>Forgot password</button>}
        {!setPassword && toInstall() && <details className="install"><summary><b>Put Gradus on your home screen</b></summary><ol><li>In Safari, tap Share <Icon name="share" size={16} /></li><li>Choose Add to Home Screen, then Add</li><li>Open Gradus from the new icon and log in there</li></ol></details>}
      </form>
    </div>
  );
}
