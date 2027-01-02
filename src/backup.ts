import { TABLES, type Exercise, type GradusDB, type Row, type TableName } from './db';
import type { Session, SetRow } from './training';

interface Backup { app: 'gradus'; version: 1; user: string; made: string; tables: Record<string, Row[]> }
const KEY = 'gradus-backup';
export const lastBackup = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const forgetBackup = () => { try { localStorage.removeItem(KEY); } catch { /* only a reminder */ } };
const noteBackup = () => { try { localStorage.setItem(KEY, new Date().toISOString()); } catch { /* only a reminder */ } };

export async function makeBackup(db: GradusDB, user: string): Promise<Backup> {
  const tables: Record<string, Row[]> = {};
  for (const t of TABLES) tables[t] = (await db.rows(t).toArray()).map(({ dirty: _, changes: _c, ...r }) => r as Row);
  return { app: 'gradus', version: 1, user, made: new Date().toISOString(), tables };
}

/** The server writes times as +00:00 and this app as Z, so compare the moment, not the text. */
const norm = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d\d-\d\d[T ]/.test(v) ? Date.parse(v) : JSON.stringify(v));
const same = (a: Row | undefined, b: Row) => !!a && Object.keys(b).every((k) => k === 'updated_at' || norm(a[k]) === norm(b[k]));
/** Puts everything in the file back as it was. Things added since then stay. Returns how many entries changed. */
export async function restoreBackup(db: GradusDB, user: string, text: string, sure: () => boolean = () => true): Promise<number | null> {
  let b: Backup;
  try { b = JSON.parse(text); } catch { throw new Error('That file isn’t a Gradus backup.'); }
  if (b?.app !== 'gradus' || b.version !== 1 || !b.tables || typeof b.tables !== 'object') throw new Error('That file isn’t a Gradus backup.');
  if (b.user !== user) throw new Error('That backup belongs to another account. Log in to that account to restore it.');
  const work: [TableName, Row][] = [];
  for (const t of TABLES) for (const r of Array.isArray(b.tables[t]) ? b.tables[t] : []) {
    if (!/^[0-9a-f-]{36}$/.test(String(r?.id))) throw new Error('This backup is damaged, so nothing was changed.');
    if (!same(await db.rows(t).get(r.id), r)) work.push([t, r]);
  }
  if (work.length && !sure()) return null;
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => { for (const [t, { updated_at: _, ...r }] of work) await db.save(t, r); });
  return work.length;
}

const cell = (v: unknown) => { let s = v == null ? '' : String(v); if (/^[=+\-@]/.test(s) && typeof v === 'string') s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export async function setsCsv(db: GradusDB) {
  const ex = new Map((await db.rows<Exercise>('exercises').toArray()).map((e) => [e.id, e])), ses = new Map((await db.rows<Session>('sessions').toArray()).filter((s) => !s.deleted).map((s) => [s.id, s]));
  const rows = (await db.rows<SetRow>('sets').toArray()).filter((s) => !s.deleted && ses.has(s.session_id))
    .map((s) => ({ s, w: ses.get(s.session_id)!, e: ex.get(s.exercise_id)?.name ?? '' }))
    .sort((a, b) => Number(b.w.imported ?? 0) - Number(a.w.imported ?? 0) || a.w.started_at.localeCompare(b.w.started_at) || a.e.localeCompare(b.e) || a.s.position - b.s.position)
    .map(({ s, w, e }) => [w.imported ? 'Log book' : w.day, w.name, e, s.position, s.kg, s.level, s.reps, s.seconds == null ? null : Math.round(s.seconds / 0.6) / 100, s.metres == null ? null : s.metres / 1000, s.note]);
  return '\uFEFF' + [['Date', 'Workout', 'Exercise', 'Set', 'Weight (kg)', 'Level', 'Reps', 'Minutes', 'Distance (km)', 'Comment'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

/** iPhone home-screen apps can't download directly, so they get the share sheet ("Save to Files"). */
export async function give(name: string, text: string, type: string) {
  const file = new File([text], name, { type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) { if ((e as Error).name === 'AbortError') return false; throw e; }
  } else {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }
  return true;
}
export async function saveBackup(db: GradusDB, user: string) {
  const ok = await give(`gradus-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await makeBackup(db, user)), 'application/json');
  if (ok) noteBackup(); return ok;
}
