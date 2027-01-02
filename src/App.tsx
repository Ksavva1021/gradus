import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityScreen, Calendar } from './Calendar';
import { arrivedToSetPassword, hasSession, lastUser, leaving, logOut, mustChoose, remember, sb, type User } from './auth';
import { GradusDB } from './db';
import { AddFood, FoodPage, MealPlan, MyFoods, Review, SlotsScreen, type FoodPart } from './Food';
import { Icon, type IconName } from './icons';
import { Intro } from './Intro';
import { Login } from './Login';
import { Exercises, Plan, WorkoutEditor } from './Plan';
import { BodyScreen, DailyTargets, MetricScreen, Profile } from './Profile';
import { Progress, type ProgressPart } from './Progress';
import { BackupReminder, Settings } from './Settings';
import { Setup } from './Setup';
import { StylesScreen } from './Styles';
import { startSync, supabaseRemote, type SyncState } from './sync';
import { DoneScreen, ExerciseScreen, SessionScreen, Today, type TodayPart } from './Train';
import type { Settings as TrainSettings } from './training';
import { isOpen, Pills, useView, type Ctx } from './ui';
import { forgetBackup } from './backup';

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

type TrainingPart = 'Calendar' | 'Workouts' | 'Exercises';
type ProfilePart = 'Body' | 'Targets' | 'Settings';
interface Parts { Today: TodayPart; Training: TrainingPart; Food: FoodPart; Progress: ProgressPart; Profile: ProfilePart }
/** Every tab opens on its first part and remembers where you were until you tap it again. */
const FIRST: Parts = { Today: 'Workout', Training: 'Calendar', Food: 'Diary', Progress: 'Training', Profile: 'Body' };
const TABS: [string, IconName][] = [['Today', 'home'], ['Training', 'weight'], ['Food', 'food'], ['Progress', 'progress'], ['Profile', 'person']];

function Home({ user, onOut }: { user: User; onOut: () => void }) {
  const db = useMemo(() => new GradusDB(`gradus-${user.id}`), [user.id]);
  const [state, setState] = useState<SyncState>('syncing'), { view, go, back, show } = useView(), tab = view.tab ?? 'Today', [day, setDay] = useState<string>(), [parts, setParts] = useState(FIRST), part = <K extends keyof Parts>(k: K) => (p: Parts[K]) => { setParts((x) => ({ ...x, [k]: p })); scrollTo(0, 0); };
  // Someone brand new: nothing planned, nothing logged, no target and not skipped. Only asked once the first sync shows the account really is empty.
  const fresh = useLiveQuery(async () => { const n = (await db.rows<TrainSettings>('settings').get(user.id))?.nutrition; return !n?.mode && !n?.skipped && !(await db.rows('workouts').count()) && !(await db.rows('sessions').count()) && !(await db.rows('meals').count()); }, [db, user.id]), [checked, setChecked] = useState(false);
  useEffect(() => { if (state === 'synced') setChecked(true); }, [state]);
  // Nothing can be changed before this device has received what's already in the account. Otherwise an empty phone could overwrite it.
  const ready = useLiveQuery(async () => !!(await db.meta.get('first')) || !!(await db.meta.get('pulled:shared_foods')), [db]);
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
    sync.current?.stop(); await logOut('local'); await db.delete(); forgetBackup(); history.replaceState(null, ''); onOut();
  };
  const ctx: Ctx = { db, uid: user.id, saved: () => sync.current?.soon(), go, back };
  const food = { targets: <Setup key={view.slot} ctx={ctx} style={view.slot} guide={view.step === 'guide'} />, styles: <StylesScreen ctx={ctx} />, slots: <SlotsScreen ctx={ctx} />, plan: <MealPlan ctx={ctx} />, mine: <MyFoods ctx={ctx} open={view.step} />, review: <Review ctx={ctx} />, add: <AddFood key={`${view.slot}${view.log}`} ctx={ctx} slot={view.slot ?? ''} day={view.day ?? ''} log={view.log} step={view.step} /> } as Record<string, React.ReactNode>;
  const open = view.intro || (fresh && checked && !isOpen(view)) ? <Intro ctx={ctx} depth={view.intro ?? 0} step={view.step} /> : view.food ? food[view.food] : view.activity ? <ActivityScreen key={view.activity} ctx={ctx} id={view.activity} day={view.day} cardio={view.slot === 'cardio'} /> : view.metric ? (view.metric === 'body' ? <BodyScreen ctx={ctx} /> : <MetricScreen key={view.metric} ctx={ctx} k={view.metric} />)
    : view.workout ? <WorkoutEditor key={view.workout} ctx={ctx} id={view.workout} />
    : view.session ? (view.done ? <DoneScreen ctx={ctx} id={view.session} /> : view.exercise ? <ExerciseScreen ctx={ctx} id={view.session} exerciseId={view.exercise} sync={label} replace={(v) => go(v, true)} /> : <SessionScreen ctx={ctx} id={view.session} sync={label} change={view.step === 'change'} />) : null;
  const asking = !!fresh && checked; useEffect(() => { if (!asking) scrollTo(0, 0); }, [asking]);
  if (ready === undefined) return null;
  if (!ready) return <main className="app deep"><h1>Getting your data</h1><p className="muted" role="status">{state === 'offline' ? 'You’re offline. It starts by itself once there’s a connection.' : state === 'error' ? 'The cloud isn’t answering. Gradus keeps trying by itself.' : 'The first time on a device takes a moment.'}</p>{(state === 'offline' || state === 'error') && <button className="second" onClick={() => sync.current?.soon(0)}>Try now</button>}<button className="quiet" onClick={out}>Log out</button></main>;
  // The tab stays alive underneath, so closing something returns to the same day, chart and place on the page.
  return (
    <>
      {open && <main className="app deep">{open}</main>}
      <div hidden={!!open}>
      <main className="app roomy">
        <header className="top"><div>{tab === 'Today' && <span className="muted small">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>}<h1>{tab}</h1></div><span className="pill" role="status"><span style={{ color: state === 'error' ? 'var(--bad)' : state === 'offline' ? 'var(--warn)' : 'var(--ok)', display: 'flex' }}><Icon name="cloud" size={16} /></span>{label}</span></header>
        {tab === 'Today' ? <Today ctx={ctx} top={<BackupReminder ctx={ctx} />} at={parts.Today} pick={part('Today')} toPlan={() => { part('Training')('Workouts'); show('Training'); }} toFood={() => { part('Food')('Diary'); show('Food'); }} openDay={(x) => { setDay(x); part('Training')('Calendar'); show('Training'); }} />
          : tab === 'Training' ? <><Pills label="Training" items={[['Calendar', 'plan'], ['Workouts', 'weight'], ['Exercises', 'list']]} at={parts.Training} pick={part('Training')} />{parts.Training === 'Calendar' ? <Calendar ctx={ctx} start={day} /> : parts.Training === 'Workouts' ? <Plan ctx={ctx} /> : <Exercises ctx={ctx} />}</>
          : tab === 'Food' ? <FoodPage ctx={ctx} at={parts.Food} pick={part('Food')} />
          : tab === 'Profile' ? <><Pills label="Profile" items={[['Body', 'person'], ['Targets', 'target'], ['Settings', 'settings']]} at={parts.Profile} pick={part('Profile')} />{parts.Profile === 'Body' ? <Profile ctx={ctx} /> : parts.Profile === 'Targets' ? <DailyTargets ctx={ctx} toFood={() => { part('Food')('Target'); show('Food'); }} /> : <Settings ctx={ctx} email={user.email} out={out} />}</>
          : <Progress ctx={ctx} at={parts.Progress} pick={part('Progress')} />}
      </main>
      <nav aria-label="Main">{TABS.map(([t, i]) => <button key={t} aria-current={t === tab ? 'page' : undefined} onClick={() => { setDay(undefined); if (t === tab) setParts((x) => ({ ...x, [t]: FIRST[t as keyof Parts] })); show(t); }}><Icon name={i} size={23} />{t}</button>)}</nav>
      </div>
    </>
  );
}
