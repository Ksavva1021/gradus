import { useState, type FormEvent } from 'react';
import { linkError, sb } from './auth';
import bg from './img/login.jpg';
import mark from './img/mark.svg';

const friendly = (m: string) =>
  /invalid login/i.test(m) ? 'That email and password don’t match.'
  : /fetch|network|load failed/i.test(m) ? 'No connection. You need one the first time you log in.'
  : m;

export function Login({ setPassword, onDone }: { setPassword: boolean; onDone: () => void }) {
  const [email, setEmail] = useState(''), [pw, setPw] = useState(''), [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(linkError ? { bad: true, text: 'That link has expired or was already used. Ask for a new one.' } : null);
  const go = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    const { error } = setPassword ? await sb.auth.updateUser({ password: pw }) : await sb.auth.signInWithPassword({ email: email.trim(), password: pw });
    setBusy(false);
    if (error) setMsg({ bad: true, text: friendly(error.message) }); else onDone();
  };
  const forgot = async () => {
    if (!email.trim()) return setMsg({ bad: true, text: 'Type your email first, then tap this again.' });
    const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + import.meta.env.BASE_URL });
    setMsg(error ? { bad: true, text: friendly(error.message) } : { bad: false, text: 'If that email has an account, a link is on its way.' });
  };
  return (
    <div className="login" style={{ backgroundImage: `url(${bg})` }}>
      <form onSubmit={go}>
        <img className="mark" src={mark} alt="" />
        <h1>Gradus</h1>
        <p className="muted">{setPassword ? 'Choose a password to finish setting up.' : 'Step by step, week by week.'}</p>
        {!setPassword && <label>Email<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>}
        <label>{setPassword ? 'New password (10 characters or more)' : 'Password'}
          <input type="password" autoComplete={setPassword ? 'new-password' : 'current-password'} required minLength={setPassword ? 10 : undefined} value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        {msg && <p role="alert" className={msg.bad ? 'bad' : 'muted'}>{msg.text}</p>}
        <button className="primary" disabled={busy}>{busy ? 'One moment' : setPassword ? 'Save password' : 'Log in'}</button>
        {!setPassword && <button type="button" className="quiet" onClick={forgot}>Forgot password</button>}
      </form>
    </div>
  );
}
