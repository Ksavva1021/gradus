import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityScreen, Calendar } from './Calendar';
import { arrivedToSetPassword, hasSession, lastUser, leaving, logOut, mustChoose, remember, sb, type User } from './auth';
import { GradusDB } from './db';
import { AddFood, FoodPage, MealPlan, MyFoods, Review, SlotsScreen } from './Food';
import { Icon, type IconName } from './icons';
import { Login } from './Login';
import { Plan, WorkoutEditor } from './Plan';
import { BodyScreen, MetricScreen, Profile } from './Profile';
import { Progress } from './Progress';
import { BackupReminder, Settings } from './Settings';
import { Setup } from './Setup';
import { StylesScreen } from './Styles';
import { startSync, supabaseRemote, type SyncState } from './sync';
import { DoneScreen, ExerciseScreen, SessionScreen, Today } from './Train';
import type { Settings as TrainSettings } from './training';
import { useView, type Ctx } from './ui';

export function App() {
  const [user, setUser] = useState<User | null>(lastUser);
  const [choosing, choose] = useState(arrivedToSetPassword), [ended, setEnded] = useState('');
  const setChoosing = (on: boolean) => { mustChoose(on); choose(on); }, drop = () => { remember(null); setUser(null); };
  useEffect(() => {
    const { data } = sb.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setChoosing(true);
      if (s) { const u = { id: s.user.id, email: s.user.email ?? '' }; remember(u); setUser((old) => (old?.id === u.id ? old : u)); }
      // No session while offline is normal. When the server has ended the login, ask for it again and keep everything stored on this device.
      else if ((event === 'SIGNED_OUT' || event === 'INITIAL_SESSION') && !leaving && !hasSession()) { const was = lastUser(); if (was) { setEnded(was.email); drop(); } }
    });
    return () => data.subscription.unsubscribe();
  }, []);
  if (choosing || !user) return <Login setPassword={choosing && !!user} ended={ended} email={user?.email} onDone={() => { setChoosing(false); setEnded(''); }} onSaved={() => { setChoosing(false); drop(); }} />;
  return <Home key={user.id} user={user} onOut={drop} />;
}

const TABS: [string, IconName][] = [['Today', 'home'], ['Training', 'weight'], ['Food', 'food'], ['Progress', 'progress'], ['Profile', 'person']];

function Home({ user, onOut }: { user: User; onOut: () => void }) {
  const db = useMemo(() => new GradusDB(`gradus-${user.id}`), [user.id]);
  const [state, setState] = useState<SyncState>('syncing'), [tab, setTab] = useState('Today'), [view, go] = useView(), [day, setDay] = useState<string>(), [part, setPart] = useState<'Calendar' | 'Workouts'>('Calendar');
  // Someone brand new: nothing planned, nothing logged, no target and not skipped. Only asked once the first sync shows the account really is empty.
  const fresh = useLiveQuery(async () => { const n = (await db.rows<TrainSettings>('settings').get(user.id))?.nutrition; return !n?.mode && !n?.skipped && !(await db.rows('workouts').count()) && !(await db.rows('sessions').count()) && !(await db.rows('meals').count()); }, [db, user.id]), [checked, setChecked] = useState(false);
  useEffect(() => { if (state === 'synced') setChecked(true); }, [state]);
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
    sync.current?.stop(); await logOut('local'); await db.delete(); onOut();
  };
  const ctx: Ctx = { db, uid: user.id, saved: () => sync.current?.soon(), go, back: () => (history.state?.view ? history.back() : go({})) };
  const food = { targets: <Setup key={view.slot} ctx={ctx} style={view.slot} />, styles: <StylesScreen ctx={ctx} />, slots: <SlotsScreen ctx={ctx} />, plan: <MealPlan ctx={ctx} />, mine: <MyFoods ctx={ctx} />, review: <Review ctx={ctx} />, add: <AddFood key={`${view.slot}${view.log}`} ctx={ctx} slot={view.slot ?? ''} day={view.day ?? ''} log={view.log} /> } as Record<string, React.ReactNode>;
  const open = fresh && checked && !Object.keys(view).length ? <Setup ctx={ctx} welcome /> : view.food ? food[view.food] : view.activity ? <ActivityScreen key={view.activity} ctx={ctx} id={view.activity} day={view.day} /> : view.metric ? (view.metric === 'body' ? <BodyScreen ctx={ctx} /> : <MetricScreen key={view.metric} ctx={ctx} k={view.metric} />)
    : view.workout ? <WorkoutEditor key={view.workout} ctx={ctx} id={view.workout} />
    : view.session ? (view.done ? <DoneScreen ctx={ctx} id={view.session} /> : view.exercise ? <ExerciseScreen ctx={ctx} id={view.session} exerciseId={view.exercise} sync={label} replace={(v) => go(v, true)} /> : <SessionScreen ctx={ctx} id={view.session} sync={label} />) : null;
  if (open) return <main className="app deep">{open}</main>;
  return (
    <>
      <main className={`app${(tab !== 'Training' || part === 'Calendar') && tab !== 'Profile' ? ' roomy' : ''}`}>
        <header className="top"><div>{tab === 'Today' && <span className="muted small">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>}<h1>{tab}</h1></div><span className="pill" role="status"><span style={{ color: state === 'error' ? 'var(--bad)' : state === 'offline' ? '#FFC44A' : 'var(--ok)', display: 'flex' }}><Icon name="cloud" size={16} /></span>{label}</span></header>
        {tab === 'Today' ? <><BackupReminder ctx={ctx} /><Today ctx={ctx} toPlan={() => { setPart('Workouts'); setTab('Training'); }} toFood={() => setTab('Food')} openDay={(x) => { setDay(x); setPart('Calendar'); setTab('Training'); }} /></> : tab === 'Training' ? <><div className="seg big" role="group" aria-label="Training">{(['Calendar', 'Workouts'] as const).map((x) => <button key={x} aria-pressed={x === part} onClick={() => setPart(x)}>{x}</button>)}</div>{part === 'Calendar' ? <Calendar ctx={ctx} start={day} /> : <Plan ctx={ctx} />}</>
          : tab === 'Food' ? <FoodPage ctx={ctx} /> : tab === 'Profile' ? <><Profile ctx={ctx} /><h2 className="sep">Settings</h2><Settings ctx={ctx} email={user.email} out={out} /></>
          : <Progress ctx={ctx} />}
      </main>
      <nav aria-label="Main">{TABS.map(([t, i]) => <button key={t} aria-current={t === tab ? 'page' : undefined} onClick={() => { setDay(undefined); setTab(t); scrollTo(0, 0); }}><Icon name={i} size={23} />{t}</button>)}</nav>
    </>
  );
}
