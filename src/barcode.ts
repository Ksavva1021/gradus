import type { FoodFacts } from './food';

/** Checks the last digit, so a smudged or half-read code isn't looked up. Returns 13 digits for the common kinds. */
export function cleanCode(raw: string): string | null {
  const d = raw.replace(/\D/g, ''); if (![8, 12, 13, 14].includes(d.length)) return null;
  const sum = [...d.slice(0, -1)].reverse().reduce((s, c, i) => s + Number(c) * (i % 2 ? 1 : 3), 0);
  if ((10 - (sum % 10)) % 10 !== Number(d.at(-1))) return null;
  return d.length === 12 ? `0${d}` : d.length === 14 && d[0] === '0' ? d.slice(1) : d;
}
type Off = { product_name?: string; brands?: string; serving_quantity?: number | string; serving_quantity_unit?: string; product_quantity_unit?: string; nutriments?: Record<string, unknown> };
/** Open Food Facts is filled in by volunteers, so anything can be missing or wrong. */
export function fromOff(p: Off | undefined, code: string): (Partial<FoodFacts> & { barcode: string }) | null {
  const n = p?.nutriments; if (!p || !n) return null;
  const v = (k: string) => { const x = n[`${k}_100g`]; const y = x === '' || x == null ? NaN : Number(x); return Number.isFinite(y) && y >= 0 ? Math.round(y * 10) / 10 : undefined; };
  const kj = v('energy-kj') ?? v('energy'), kcal = v('energy-kcal') ?? (kj != null ? Math.round(kj / 4.184) : undefined), serving = Number(p.serving_quantity);
  return { barcode: code, name: (p.product_name ?? '').trim().slice(0, 80), brand: (p.brands ?? '').split(',')[0].trim().slice(0, 60) || null, basis: /^(ml|cl|l)$/i.test(p.serving_quantity_unit ?? p.product_quantity_unit ?? '') ? 'ml' : 'g',
    kcal, protein: v('proteins'), carbs: v('carbohydrates'), fat: v('fat'), fibre: v('fiber') ?? null, serving: serving > 0 && serving <= 5000 ? serving : null, serving_name: serving > 0 ? 'serving' : null };
}
/** null = not in their list. Throws when there's no connection or they don't answer. */
export async function lookUp(code: string, get: typeof fetch = fetch) {
  const fields = 'product_name,brands,nutriments,serving_quantity,serving_quantity_unit,product_quantity_unit', stop = AbortSignal.timeout(10_000); let last: unknown;
  for (const v of ['v2', 'v3']) {
    try {
      const r = await get(`https://world.openfoodfacts.org/api/${v}/product/${code}?fields=${fields}&app_name=Gradus`, { signal: stop });
      if (r.status === 404) return null;
      if (r.ok) return fromOff(((await r.json()) as { product?: Off }).product, code);
      last = new Error(String(r.status));
    } catch (e) { last = e; }
  }
  throw last;
}
