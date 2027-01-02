import type { Row, Unit } from './db';
import { addDays, type Mark } from './schedule';
import { dayId, short, weekOf, type Point } from './stats';
import { today, type SetRow } from './training';
import type { Ctx } from './ui';

export interface Reading extends Row { day: string; metric: string; value: number }
export interface Tracker extends Row { key: string; name: string | null; unit: string | null; goal: number | null; goal_day: string | null; start: number | null; position: number }
export interface Activity extends Row { day: string; kind: string; name: string | null; seconds: number | null; metres: number | null; bpm: number | null; note: string | null }
export type { Mark };

export interface Def { key: string; name: string; unit: string; group: 'health' | 'body' | 'daily' | 'own'; how?: string[]; max?: number }
/** Waist, hip, arm, thigh and calf follow the tape positions in the CDC's NHANES manuals (2004 and 2021). The others are common tape positions. */
export const DEFS: Def[] = [
  { key: 'weight', name: 'Weight', unit: 'kg', group: 'health', max: 500, how: ['Same scale, same time. Mornings, after the toilet and before eating, vary the least.', 'No shoes, light clothes, standing still in the middle of the scale.', 'It moves up and down from day to day. Look at the weeks, not one morning.'] },
  { key: 'rhr', name: 'Resting heart rate', unit: 'bpm', group: 'health', max: 220, how: ['Measure soon after waking, before coffee and before getting up.', 'Count your pulse at the wrist for 60 seconds, or read it from your watch.'] },
  { key: 'fat', name: 'Body fat', unit: '%', group: 'health', max: 75, how: ['Home scales and calipers are rough. Stick to one method and watch the direction, not the exact number.'] },
  { key: 'sleep', name: 'Sleep', unit: 'h', group: 'health', max: 24, how: ['Hours you slept last night, not hours in bed.'] },
  { key: 'neck', name: 'Neck', unit: 'cm', group: 'body', max: 100, how: ['Stand tall, look ahead, shoulders down.', 'Tape just below the Adam’s apple, level all the way round.'] },
  { key: 'shoulders', name: 'Shoulders', unit: 'cm', group: 'body', max: 250, how: ['Arms hanging loose at your sides.', 'Tape around the widest part of your shoulders, level front and back. Easier with someone’s help.'] },
  { key: 'chest', name: 'Chest', unit: 'cm', group: 'body', max: 250, how: ['Lift your arms, place the tape level around the fullest part of your chest, then lower your arms.', 'Read it after a normal breath out.'] },
  { key: 'arm', name: 'Upper arm', unit: 'cm', group: 'body', max: 100, how: ['Right arm hanging loose, muscle relaxed.', 'Tape around the middle, halfway between the top of the shoulder and the elbow.'] },
  { key: 'forearm', name: 'Forearm', unit: 'cm', group: 'body', max: 80, how: ['Right arm relaxed, palm up.', 'Tape around the widest part, just below the elbow.'] },
  { key: 'waist', name: 'Waist', unit: 'cm', group: 'body', max: 250, how: ['Find the top of your hip bone at your side. The tape goes just above it.', 'Keep it level all the way round and snug, without pressing in.', 'Read it after a normal breath out. Don’t suck your stomach in.'] },
  { key: 'hips', name: 'Hips', unit: 'cm', group: 'body', max: 250, how: ['Feet together, standing straight.', 'Tape level around the widest part of your buttocks, snug but not pressing in.'] },
  { key: 'thigh', name: 'Thigh', unit: 'cm', group: 'body', max: 130, how: ['Right leg a little forward, knee slightly bent, weight on the left leg.', 'Tape halfway between the crease of your hip and the top of your kneecap.'] },
  { key: 'calf', name: 'Calf', unit: 'cm', group: 'body', max: 90, how: ['Sit with your right foot flat on the floor.', 'Slide the tape up and down until you find the widest part.'] },
  { key: 'steps', name: 'Steps', unit: 'steps', group: 'daily', max: 200000 },
  { key: 'water', name: 'Water', unit: 'ml', group: 'daily', max: 20000 },
];
export const TAPE = 'Same side, same tape and same time of day each time. Measure twice and keep the middle value.';
export const defOf = (key: string, trackers: Tracker[]): Def | undefined => DEFS.find((d) => d.key === key) ?? (() => { const t = trackers.find((x) => x.key === key && x.name); return t && { key, name: t.name!, unit: t.unit ?? '', group: 'own' as const }; })();

const r1 = (n: number, p = 1) => Math.round(n * 10 ** p) / 10 ** p;
/** Stored in kg and cm. Someone who works in lb sees lb and inches. */
export const unitOf = (d: Def, u: Unit) => (u === 'lb' && d.group !== 'own' ? ({ kg: 'lb', cm: 'in' } as Record<string, string>)[d.unit] ?? d.unit : d.unit);
/** Things people invent themselves keep the unit they typed. */
const us = (d: Def, u: Unit) => u === 'lb' && d.group !== 'own';
export const out = (v: number, d: Def, u: Unit) => (us(d, u) && d.unit === 'kg' ? r1(v * 2.20462262) : us(d, u) && d.unit === 'cm' ? r1(v / 2.54) : r1(v, 2));
/** "72.5 kg", but "7 (1–10)" when the unit is really a scale. */
export const withUnit = (n: string, un: string) => (!un ? n : /^\d/.test(un) ? `${n} (${un})` : `${n} ${un}`);
export const into = (v: number, d: Def, u: Unit) => (us(d, u) && d.unit === 'kg' ? r1(v / 2.20462262, 4) : us(d, u) && d.unit === 'cm' ? r1(v * 2.54, 4) : v);

export const bmi = (kg: number, cm: number) => r1(kg / (cm / 100) ** 2);
export const latest = (l: Reading[], key: string) => l.filter((r) => r.metric === key).sort((a, b) => b.day.localeCompare(a.day))[0];
/** How far along a goal is, 0 to 1, whichever direction it goes. */
export const towards = (start: number | null, now: number, goal: number) => {
  if (start == null || start === goal) return now === goal ? 1 : 0;
  return Math.max(0, Math.min(1, (now - start) / (goal - start)));
};
export async function log({ db, uid, saved }: Ctx, metric: string, day: string, value: number | null) {
  const id = await dayId(`${uid}:${metric}`, day);
  if (value === null) { if (await db.rows('readings').get(id)) await db.remove('readings', id); } else await db.save('readings', { id, day, metric, value, deleted: false });
  saved();
}
/** Adds to what is stored, so quick taps all count. */
export async function addTo({ db, uid, saved }: Ctx, metric: string, day: string, by: number, top: number) {
  const row = await db.change<Reading>('readings', await dayId(`${uid}:${metric}`, day), (r) => ({ day, metric, value: Math.min((r && !r.deleted ? Number(r.value) : 0) + by, top), deleted: false }));
  saved(); return Number(row?.value ?? 0);
}
const at = (day: string) => Date.parse(`${day}T12:00:00Z`) / 864e5;
/** With the year, once it's not this year. */
export const full = (day: string) => (day.slice(0, 4) === today().slice(0, 4) ? short(day) : `${short(day)} ${day.slice(0, 4)}`);
/** Every reading, or one average per week once there are too many to tell apart. */
export function series(l: { day: string; value: number }[], from: string): Point[] {
  const x = l.filter((r) => r.day >= from).sort((a, b) => a.day.localeCompare(b.day));
  if (x.length <= 31) return x.map((r) => ({ label: short(r.day), long: full(r.day), value: r.value, at: at(r.day) }));
  const w = new Map<string, number[]>(); for (const r of x) w.set(weekOf(r.day), [...(w.get(weekOf(r.day)) ?? []), r.value]);
  return [...w].map(([k, v]) => ({ label: short(k), long: `Average, week of ${full(k)}`, at: at(k), value: r1(v.reduce((a, b) => a + b, 0) / v.length) }));
}

export const SPORTS: [string, string, 'run' | 'walk' | 'bike' | 'swim' | 'cardio'][] = [['run', 'Run', 'run'], ['walk', 'Walk', 'walk'], ['cycle', 'Cycling', 'bike'], ['swim', 'Swim', 'swim'], ['hike', 'Hike', 'walk'], ['row', 'Rowing', 'cardio'], ['machine', 'Cardio machine', 'cardio'], ['sport', 'Sport', 'run'], ['other', 'Something else', 'cardio']];
export const sportOf = (kind: string) => SPORTS.find((s) => s[0] === kind) ?? SPORTS[SPORTS.length - 1];
export const titleOf = (a: Activity) => a.name || sportOf(a.kind)[1];
export const facts = (a: Activity) => {
  const min = a.seconds ? Math.round(a.seconds / 60) : 0, km = a.metres ? Math.round(a.metres / 10) / 100 : 0, pace = a.seconds && a.metres && ['run', 'walk', 'hike'].includes(a.kind) ? a.seconds / (a.metres / 1000) : 0;
  return [min && `${min} min`, km && `${km} km`, pace && `${Math.floor(pace / 60)}:${String(Math.floor(pace % 60)).padStart(2, '0')} per km`, a.bpm && `${a.bpm} bpm`].filter(Boolean).join(', ');
};
/** Minutes of cardio on a day: every activity but walks, plus cardio logged inside a workout. Walks already show up in the steps. */
export const cardioMinutes = (a: Activity[], sets: SetRow[]) => Math.round((a.filter((x) => x.kind !== 'walk').reduce((t, x) => t + (x.seconds ?? 0), 0) + sets.reduce((t, x) => t + (x.seconds ?? 0), 0)) / 60);
export const daysBack = (day: string, n: number) => addDays(day, 1 - n);
