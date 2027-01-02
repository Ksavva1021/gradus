import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityScreen, Calendar } from './Calendar';
import { arrivedToSetPassword, lastUser, remember, sb, type User } from './auth';
import { GradusDB } from './db';
import { Icon, type IconName } from './icons';
import { Login } from './Login';
import { Plan, WorkoutEditor } from './Plan';
import { BodyScreen, MetricScreen, Profile } from './Profile';
import { Progress } from './Progress';
import { BackupReminder, Settings } from './Settings';
import { startSync, supabaseRemote, type SyncState } from './sync';
import { DoneScreen, ExerciseScreen, SessionScreen, Today } from './Train';
import { useView, type Ctx } from './ui';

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

const TABS: [string, IconName][] = [['Today', 'home'], ['Calendar', 'plan'], ['Plan', 'list'], ['Progress', 'progress'], ['Profile', 'person']];

function Home({ user, onOut }: { user: User; onOut: () => void }) {
  const db = useMemo(() => new GradusDB(`gradus-${user.id}`), [user.id]);
  const [state, setState] = useState<SyncState>('syncing'), [tab, setTab] = useState('Today'), [view, go] = useView(), [day, setDay] = useState<string>();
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
  const ctx: Ctx = { db, uid: user.id, saved: () => sync.current?.soon(), go, back: () => (history.state?.view ? history.back() : go({})) };
  const open = view.activity ? <ActivityScreen key={view.activity} ctx={ctx} id={view.activity} day={view.day} /> : view.metric ? (view.metric === 'body' ? <BodyScreen ctx={ctx} /> : <MetricScreen key={view.metric} ctx={ctx} k={view.metric} />)
    : view.workout ? <WorkoutEditor key={view.workout} ctx={ctx} id={view.workout} />
    : view.session ? (view.done ? <DoneScreen ctx={ctx} id={view.session} /> : view.exercise ? <ExerciseScreen ctx={ctx} id={view.session} exerciseId={view.exercise} sync={label} replace={(v) => go(v, true)} /> : <SessionScreen ctx={ctx} id={view.session} sync={label} />) : null;
  if (open) return <main className="app deep">{open}</main>;
  return (
    <>
      <main className={`app${tab !== 'Plan' && tab !== 'Profile' ? ' roomy' : ''}`}>
        <header className="top"><div>{tab === 'Today' && <span className="muted small">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>}<h1>{tab}</h1></div><span className="pill" role="status"><span style={{ color: state === 'error' ? 'var(--bad)' : state === 'offline' ? '#FFC44A' : 'var(--ok)', display: 'flex' }}><Icon name="cloud" size={16} /></span>{label}</span></header>
        {tab === 'Today' ? <><BackupReminder ctx={ctx} /><Today ctx={ctx} toPlan={() => setTab('Plan')} openDay={(x) => { setDay(x); setTab('Calendar'); }} /></> : tab === 'Plan' ? <Plan ctx={ctx} />
          : tab === 'Calendar' ? <Calendar ctx={ctx} start={day} /> : tab === 'Profile' ? <><Profile ctx={ctx} /><h2 className="sep">Settings</h2><Settings ctx={ctx} email={user.email} out={out} /></>
          : <Progress ctx={ctx} />}
      </main>
      <nav aria-label="Main">{TABS.map(([t, i]) => <button key={t} aria-current={t === tab ? 'page' : undefined} onClick={() => { setDay(undefined); setTab(t); scrollTo(0, 0); }}><Icon name={i} size={23} />{t}</button>)}</nav>
    </>
  );
}
