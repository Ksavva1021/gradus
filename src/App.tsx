import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { arrivedToSetPassword, lastUser, remember, sb, type User } from './auth';
import { GradusDB, type Exercise, type Kind } from './db';
import { Icon, type IconName } from './icons';
import { Login } from './Login';
import { startSync, supabaseRemote, type SyncState } from './sync';

export function App() {
  const [user, setUser] = useState<User | null>(lastUser);
  const [choosing, setChoosing] = useState(arrivedToSetPassword);
  useEffect(() => {
    const { data } = sb.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setChoosing(true);
      if (s) { const u = { id: s.user.id, email: s.user.email ?? '' }; remember(u); setUser((old) => (old?.id === u.id ? old : u)); }
      // No session while offline is normal, so only an explicit log out clears the person.
    });
    return () => data.subscription.unsubscribe();
  }, []);
  if (choosing || !user) return <Login setPassword={choosing && !!user} onDone={() => setChoosing(false)} />;
  return <Home key={user.id} user={user} onOut={() => { remember(null); setUser(null); }} />;
}

const TABS: [string, IconName][] = [['Today', 'home'], ['Progress', 'progress'], ['Plan', 'plan'], ['Settings', 'settings']];
const KINDS: [Kind, string, string][] = [
  ['weight', 'Weights', 'kg or lb'], ['level', 'Machine', 'numbered levels'], ['body', 'Bodyweight', 'reps'], ['cardio', 'Cardio', 'time and distance'],
];

function Home({ user, onOut }: { user: User; onOut: () => void }) {
  const db = useMemo(() => new GradusDB(`gradus-${user.id}`), [user.id]);
  const [state, setState] = useState<SyncState>('syncing'), [tab, setTab] = useState('Plan');
  const sync = useRef<ReturnType<typeof startSync>>(null);
  const waiting = useLiveQuery(() => db.pending(), [db]) ?? 0;
  useEffect(() => {
    void navigator.storage?.persist?.(); // ask the browser not to clear unsent data
    const s = (sync.current = startSync(db, supabaseRemote(sb), setState));
    return () => s.stop();
  }, [db]);
  const label = state === 'offline' ? (waiting ? `Offline, ${waiting} saved here` : 'Offline') : state === 'error' ? 'Couldn’t sync, will retry' : waiting || state === 'syncing' ? 'Syncing' : 'Synced';
  const out = async () => {
    if (waiting && !confirm(`${waiting} change${waiting > 1 ? 's haven’t' : ' hasn’t'} reached the cloud yet and will be lost. Log out anyway?`)) return;
    sync.current?.stop(); await sb.auth.signOut({ scope: 'local' }); await db.delete(); onOut();
  };
  return (
    <>
      <main className="app">
        <header className="top"><h1>{tab}</h1><span className="pill" role="status"><span style={{ color: state === 'error' ? 'var(--bad)' : state === 'offline' ? '#FFC44A' : 'var(--ok)', display: 'flex' }}><Icon name="cloud" size={16} /></span>{label}</span></header>
        {tab === 'Plan' ? <Exercises db={db} saved={() => sync.current?.soon()} />
          : tab === 'Settings' ? <section className="card"><p><span className="muted small">Logged in as</span><br />{user.email}</p><button className="quiet" onClick={out}>Log out</button></section>
          : <section className="card"><h2>Coming next</h2><p className="muted">{tab === 'Today' ? 'Your workout and meals for the day will be here.' : 'Your charts will be here once you’ve logged a few workouts.'}</p></section>}
      </main>
      <nav aria-label="Main">{TABS.map(([t, i]) => <button key={t} aria-current={t === tab ? 'page' : undefined} onClick={() => setTab(t)}><Icon name={i} size={23} />{t}</button>)}</nav>
    </>
  );
}

function Exercises({ db, saved }: { db: GradusDB; saved: () => void }) {
  const list = useLiveQuery(async () => (await db.rows<Exercise>('exercises').toArray()).filter((e) => !e.deleted).sort((a, b) => a.name.localeCompare(b.name)), [db]);
  const [name, setName] = useState(''), [kind, setKind] = useState<Kind>('weight');
  const add = async (e: FormEvent) => {
    e.preventDefault(); const n = name.trim(); if (!n) return;
    await db.save('exercises', { name: n, kind, unit: null }); setName(''); saved();
  };
  const remove = async (x: Exercise) => { if (confirm(`Remove ${x.name}?`)) { await db.remove('exercises', x.id); saved(); } };
  return (
    <>
      <form className="card" onSubmit={add}>
        <h2>Add an exercise</h2>
        <label>Name<input value={name} maxLength={80} placeholder="Bench press" onChange={(e) => setName(e.target.value)} /></label>
        <div className="kinds" role="group" aria-label="Type">{KINDS.map(([k, t]) => <button type="button" key={k} className={`kind ${k}`} aria-pressed={k === kind} onClick={() => setKind(k)}><Icon name={k} />{t}</button>)}</div>
        <button className="primary" disabled={!name.trim()}>Add exercise</button>
      </form>
      <section className="card"><h2>Your exercises</h2>
        {list?.length === 0 && <p className="muted">None yet. Add the ones you do most.</p>}
        {list?.map((x) => { const k = KINDS.find((q) => q[0] === x.kind)!; return (
          <div className="row" key={x.id}><span className={`badge ${x.kind}`}><Icon name={x.kind} /></span><div><b>{x.name}</b><span className="muted small">{k[1]}, {k[2]}</span></div><button className="quiet small" aria-label={`Remove ${x.name}`} onClick={() => remove(x)}>Remove</button></div>); })}
      </section>
    </>
  );
}
