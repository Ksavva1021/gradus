import Dexie, { type Table } from 'dexie';

export const TABLES = ['settings', 'exercises', 'workouts', 'sessions', 'sets', 'meals', 'meal_logs', 'habits', 'habit_logs', 'day_marks', 'activities', 'readings', 'trackers', 'foods'] as const;
/** Read-only on every device: the food list everyone shares. Never pushed, never in a backup. */
export const PULLS = [...TABLES, 'shared_foods'] as const;
export type TableName = (typeof PULLS)[number];
export type Kind = 'weight' | 'level' | 'body' | 'cardio';
export type Unit = 'kg' | 'lb';
/** dirty = 1 means saved on this device but not yet confirmed by the server. */
export interface Row { id: string; updated_at: string; deleted: boolean; dirty?: 0 | 1; [k: string]: unknown }
export interface Exercise extends Row { name: string; kind: Kind; unit: Unit | null }

export class GradusDB extends Dexie {
  meta!: Table<{ key: string; value: string }, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({
      settings: 'id, dirty', exercises: 'id, dirty, name', workouts: 'id, dirty', sessions: 'id, dirty, day',
      sets: 'id, dirty, session_id, exercise_id', meals: 'id, dirty', meal_logs: 'id, dirty, day', meta: 'key',
    });
    this.version(2).stores({ habits: 'id, dirty', habit_logs: 'id, dirty, day' });
    this.version(3).stores({ day_marks: 'id, dirty, day', activities: 'id, dirty, day', readings: 'id, dirty, day, metric', trackers: 'id, dirty, key' });
    this.version(4).stores({ foods: 'id, dirty', shared_foods: 'id, dirty' });
  }
  rows<T extends Row = Row>(t: TableName) { return this.table<T, string>(t); }

  /** Save locally first. Always succeeds without a connection. */
  async save(t: TableName, row: { id?: string; [k: string]: unknown }) {
    return this.transaction('rw', this.table(t), async () => {
      const id = row.id ?? crypto.randomUUID();
      const old = await this.rows(t).get(id);
      // Never go back in time, even if this device's clock is behind the one that made the last edit.
      const at = Math.max(Date.now(), old ? Date.parse(old.updated_at) + 1 : 0);
      const next = { deleted: false, ...old, ...row, id, updated_at: new Date(at).toISOString(), dirty: 1 } as Row;
      await this.rows(t).put(next);
      return next;
    });
  }
  remove(t: TableName, id: string) { return this.save(t, { id, deleted: true }); }
  async pending() {
    let n = 0;
    for (const t of TABLES) n += await this.rows(t).where('dirty').equals(1).count();
    return n;
  }
}
