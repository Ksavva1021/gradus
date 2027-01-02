import type { Row } from './db';
import type { Macros } from './nutrition';

export interface FoodFacts { name: string; brand: string | null; basis: 'g' | 'ml'; kcal: number; protein: number; carbs: number; fat: number; fibre: number | null; serving: number | null; serving_name: string | null; barcode?: string | null }
export interface Food extends Row, FoodFacts { share?: 'pending' | 'approved' | 'rejected' | null; reply?: string | null; source?: 'typical' | 'member'; origin?: 'off' | null }
export interface Slot { id: string; name: string; kind: 'main' | 'snack' | 'pre' | 'post' | 'during'; when?: 'train' | 'rest'; was?: Pick<Slot, 'name' | 'kind'> }

export const DEFAULT_SLOTS: Slot[] = [{ id: 'breakfast', name: 'Breakfast', kind: 'main' }, { id: 'pre', name: 'Pre-workout', kind: 'pre', when: 'train' }, { id: 'post', name: 'Post-workout', kind: 'post', when: 'train' }, { id: 'lunch', name: 'Lunch', kind: 'main' }, { id: 'snack', name: 'Snacks', kind: 'snack' }, { id: 'dinner', name: 'Dinner', kind: 'main' }];
export const isNumbered = (l: Slot[]) => { const p = l.filter((s) => s.kind === 'main' || s.kind === 'snack'); return p.length > 0 && p.every((s) => /^Meal \d+$/.test(s.name)); };
/** Switch between names and numbers, and back to the names there were before. Only the labels change: the ids stay, so everything already logged stays put. */
export function relabel(slots: Slot[], to: 'names' | 'numbers'): Slot[] {
  const plain = slots.filter((s) => s.kind === 'main' || s.kind === 'snack'), last = plain.length - 1, mid = Math.floor(last / 2);
  const known = plain.some((s) => s.was);
  const snacks = Math.max(0, plain.length - 3); let n = 0, k = 0;
  return slots.map((s) => {
    const i = plain.indexOf(s); if (i < 0) return s;
    if (to === 'numbers') return { ...s, name: `Meal ${++n}`, ...(/^Meal \d+$/.test(s.name) ? {} : { was: { name: s.name, kind: s.kind } }) };
    if (known) { const { was, ...x } = s; return was ? { ...x, ...was } : !/^Meal \d+$/.test(s.name) ? x : { ...x, name: s.kind === 'snack' ? 'Snack' : 'Meal' }; }
    const main = i === 0 ? 'Breakfast' : i === last ? 'Dinner' : last >= 2 && i === mid ? 'Lunch' : null;
    return main ? { ...s, name: main, kind: 'main' } : { ...s, name: snacks > 1 ? `Snack ${++k}` : 'Snacks', kind: 'snack' };
  });
}
export const portion = (f: Pick<FoodFacts, 'kcal' | 'protein' | 'carbs' | 'fat'>, amount: number) => { const r = (x: number) => Math.round(((Number(x) * amount) / 100) * 10) / 10; return { kcal: Math.round((Number(f.kcal) * amount) / 100), protein: r(f.protein), carbs: r(f.carbs), fat: r(f.fat) }; };
export const sumUp = (l: { kcal: number | null; protein: number | null; carbs?: number | null; fat?: number | null }[]) => { const s = (k: 'kcal' | 'protein' | 'carbs' | 'fat') => Math.round(l.reduce((t, x) => t + Number(x[k] ?? 0), 0)); return { kcal: s('kcal'), protein: s('protein'), carbs: s('carbs'), fat: s('fat') }; };

const key = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}%]+/gu, ' ').trim();
export const sameFood = (a: FoodFacts, b: FoodFacts) => key(a.name) === key(b.name) && key(a.brand ?? '') === key(b.brand ?? '');
export function search<T extends FoodFacts>(l: T[], q: string): T[] {
  const words = key(q).split(' ').filter(Boolean); if (!words.length) return l;
  const score = (f: T) => { const n = key(f.name), all = `${n} ${key(f.brand ?? '')}`; if (!words.every((w) => all.includes(w))) return -1; return (n.startsWith(words[0]) ? 2 : 0) + (words.every((w) => all.split(' ').some((x) => x.startsWith(w))) ? 1 : 0) - n.length / 100; };
  return l.map((f) => [score(f), f] as const).filter(([s]) => s > -1).sort((a, b) => b[0] - a[0]).map(([, f]) => f);
}

/** Automatic checks. `stop` can't be saved at all; `wait` can be used privately but not sent to everyone. */
export function check(f: FoodFacts, shared: FoodFacts[] = []): { stop: string[]; wait: string[] } {
  const stop: string[] = [], wait: string[] = [], { kcal, protein, carbs, fat } = f, fibre = f.fibre ?? 0, calc = 4 * protein + 4 * carbs + 9 * fat + 2 * fibre;
  if (f.name.trim().length < 2) stop.push('Give it a name.');
  if ([kcal, protein, carbs, fat, fibre].some((x) => !Number.isFinite(x) || x < 0)) stop.push('Fill in every number. Use 0 if there is none.');
  if (protein + carbs + fat > 101) stop.push(`Protein, carbs and fat add up to ${Math.round(protein + carbs + fat)} g, but there are only 100 in 100 ${f.basis}.`);
  if ([protein, carbs, fat].some((x) => x > 100)) stop.push(`There can’t be more than 100 g of anything in 100 ${f.basis}.`);
  if (fibre > 100) stop.push('Check the fibre: it can’t be more than 100 g.');
  if ((f.serving ?? 0) > 5000) stop.push('That serving is too big. Check the number.');
  if (kcal > 950) stop.push('Nothing has more than 900 kcal per 100 g. Did you type kJ, or a whole packet?');
  if (!stop.length && Math.abs(calc - kcal) > Math.max(20, kcal * 0.2)) wait.push(`The calories don’t match: these macros make about ${Math.round(calc)} kcal, not ${Math.round(kcal)}. Check the label. (Alcohol and sweeteners can cause this too.)`);
  if (!stop.length && !kcal && !calc) wait.push('It has no calories at all.');
  if (shared.some((s) => sameFood(s, f))) wait.push('It’s already in the shared list.');
  return { stop, wait };
}
export type { Macros };
