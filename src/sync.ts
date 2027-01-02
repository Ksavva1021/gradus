import type { SupabaseClient } from '@supabase/supabase-js';
import { GradusDB, PULLS, TABLES, type Row, type TableName } from './db';

export interface Remote {
  push(t: TableName, rows: Row[]): Promise<void>;
  pull(t: TableName, since: string, offset: number, limit: number): Promise<(Row & { synced_at: string })[]>;
}
const PAGE = 500;
const OVERLAP_MS = 2 * 60_000; // re-read a little, so a save still in flight during the last pull isn't missed

export const supabaseRemote = (sb: SupabaseClient): Remote => ({
  async push(t, rows) {
    const { error } = await sb.from(t).upsert(rows, { onConflict: 'id', defaultToNull: false });
    if (error) throw error;
  },
  async pull(t, since, offset, limit) {
    const { data, error } = await sb.from(t).select('*').gte('synced_at', since)
      .order('synced_at').order('id').range(offset, offset + limit - 1);
    if (error) throw error;
    return data as (Row & { synced_at: string })[];
  },
});

async function pullAll(db: GradusDB, remote: Remote) {
  for (const t of PULLS) {
    const key = `pulled:${t}`;
    const last = (await db.meta.get(key))?.value;
    const since = last ? new Date(Date.parse(last) - OVERLAP_MS).toISOString() : '1970-01-01T00:00:00Z';
    let newest = last ?? '';
    for (let offset = 0; ; offset += PAGE) {
      const page = await remote.pull(t, since, offset, PAGE);
      await db.transaction('rw', db.table(t), async () => {
        for (const { synced_at, user_id: _, ...r } of page) {
          const mine = await db.rows(t).get(r.id as string);
          const keepMine = mine?.dirty && Date.parse(mine.updated_at) > Date.parse(r.updated_at as string);
          if (!keepMine) await db.rows(t).put({ ...r, dirty: 0 } as Row);
          if (!newest || Date.parse(synced_at) > Date.parse(newest)) newest = synced_at;
        }
      });
      if (page.length < PAGE) break;
    }
    if (newest) await db.meta.put({ key, value: newest });
  }
}

async function pushAll(db: GradusDB, remote: Remote) {
  for (const t of TABLES) {
    const waiting = await db.rows(t).where('dirty').equals(1).toArray();
    for (let i = 0; i < waiting.length; i += PAGE) {
      const batch = waiting.slice(i, i + PAGE);
      await remote.push(t, batch.map(({ dirty: _, ...r }) => r as Row));
      await db.transaction('rw', db.table(t), async () => {
        for (const sent of batch) {
          const now = await db.rows(t).get(sent.id);
          // Edited again while we were sending: leave it waiting.
          if (now && now.updated_at === sent.updated_at) await db.rows(t).update(sent.id, { dirty: 0 });
        }
      });
    }
  }
}

export async function syncOnce(db: GradusDB, remote: Remote) {
  await pullAll(db, remote);
  await pushAll(db, remote);
}

export type SyncState = 'syncing' | 'synced' | 'offline' | 'error';

/** Syncs on start, after each save, when the app is reopened and when the connection returns. */
export function startSync(db: GradusDB, remote: Remote, onState: (s: SyncState) => void) {
  let running = false, again = false, stopped = false, timer: ReturnType<typeof setTimeout> | undefined;
  const run = async () => {
    if (stopped) return;
    if (!navigator.onLine) return onState('offline');
    if (running) { again = true; return; }
    running = true; onState('syncing');
    try { await syncOnce(db, remote); if (!stopped) onState('synced'); }
    catch (e) {
      if (!stopped) onState(!navigator.onLine || /fetch|network|load failed/i.test(String((e as Error)?.message)) ? 'offline' : 'error');
      console.warn('Sync will retry', e);
      soon(30_000);
    } finally { running = false; if (again) { again = false; soon(0); } }
  };
  const soon = (ms = 400) => { clearTimeout(timer); timer = setTimeout(run, ms); };
  const now = () => soon(0), seen = () => { if (document.visibilityState === 'visible') soon(0); };
  const off = () => onState('offline');
  addEventListener('online', now); addEventListener('offline', off); document.addEventListener('visibilitychange', seen);
  const every = setInterval(seen, 60_000);
  void run();
  return { soon, stop() { stopped = true; clearTimeout(timer); clearInterval(every); removeEventListener('online', now); removeEventListener('offline', off); document.removeEventListener('visibilitychange', seen); } };
}
