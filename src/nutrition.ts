import { addDays } from './schedule';
import { cautions, grams, styleOf, type Split } from './styles';

export type Goal = 'lose' | 'keep' | 'gain';
export type Sex = 'male' | 'female' | 'other';
export interface Macros { protein: number; carbs: number; fat: number }
export interface Target extends Macros { kcal: number }
export interface Nutrition { mode?: 'plan' | 'auto' | 'manual'; goal?: Goal; pace?: number; sex?: Sex; born?: number; activity?: number; train?: Macros; rest?: Macros | null; measured?: number | null; skipped?: boolean; style?: string; split?: Split | null }
export const kcalOf = (m: Macros) => Math.round(4 * m.protein + 4 * m.carbs + 9 * m.fat);

export const GOALS: [Goal, string, string][] = [['lose', 'Lose fat', 'Eat a little less than you burn'], ['keep', 'Maintain', 'Eat what you burn'], ['gain', 'Gain muscle', 'Eat a little more than you burn']];
/** Numbers sit inside the FAO/WHO/UNU lifestyle ranges: 1.40–1.69, 1.70–1.99 and 2.00–2.40. */
export const ACTIVITY: [number, string, string][] = [[1.5, 'Mostly sitting', 'Desk job, little exercise'], [1.65, 'Some training', 'Sitting most of the day, training 2–4 times a week'], [1.8, 'Active', 'Training most days, or on your feet all day'], [2.1, 'Very active', 'Heavy physical work, or hours of sport every day']];
export const PACES: Record<Goal, [number, string, string][]> = {
  lose: [[0.25, 'Slow', '0.25% of your weight a week'], [0.5, 'Steady', '0.5% a week'], [0.75, 'Faster', '0.75% a week']],
  keep: [], gain: [[200, 'Lean', '200 kcal extra a day'], [360, 'Steady', '360 kcal extra a day']],
};
export const SOURCES = {
  rest: ['Mifflin-St Jeor, the most reliable of the formulas compared in a 2005 review', 'https://pure.psu.edu/en/publications/comparison-of-predictive-equations-for-resting-metabolic-rate-in-/'],
  activity: ['FAO, WHO and UN University report on energy needs', 'https://www.fao.org/3/y5686e/y5686e07.htm'],
  lose: ['ISSN position stand on diets and body composition', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5470183/'],
  gain: ['Slater and others, 2019, on energy for muscle gain', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6710320/'],
  protein: ['Morton and others, 2018, 49 trials of protein and lifting', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5867436/'],
  fat: ['EFSA dietary reference values', 'https://www.efsa.europa.eu/en/press/news/nda100326'],
  floor: ['AHA/ACC/TOS guideline on weight loss', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5819889/table/T4'],
  measured: ['Hall and Chow, 2011, on weight change and food intake', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3127505'],
} as const;
export interface Line { title: string; sum: string; result: string; why: string; source?: keyof typeof SOURCES }
export interface Advice { target?: Target; lines: Line[]; stop?: string; cautions?: string[]; maintenance?: number }
export const LOWEST = 1200;
const n0 = (x: number) => Math.round(x).toLocaleString('en-GB'), r10 = (x: number) => Math.round(x / 10) * 10;

/** Every step is returned as text too, so the app shows exactly the sum it did. */
export function advise(a: { goal: Goal; pace: number; sex: Sex; age: number; cm: number; kg: number; activity: number; measured?: number | null; style?: string; split?: Split | null }): Advice {
  const { goal, kg, cm, age } = a, lines: Line[] = [], bmi = kg / (cm / 100) ** 2;
  if (!(kg >= 30 && kg <= 350 && cm >= 120 && cm <= 230 && age > 0 && age <= 100)) return { lines, stop: 'Check your age, height and weight. Something looks off.' };
  if (age < 18) return { lines, stop: 'These formulas are made for adults. If you’re under 18, please get a target from a doctor or dietitian.' };
  if (goal === 'lose' && bmi < 20) return { lines, stop: bmi < 18.5 ? 'Your weight is already below the healthy range for your height, so Gradus won’t suggest eating less. Please talk to a doctor or dietitian.' : 'You’re near the bottom of the healthy weight range for your height. Choose “Maintain” or “Gain muscle”, or talk to a dietitian first.' };

  const sexTerm = a.sex === 'male' ? 5 : a.sex === 'female' ? -161 : -78, rest = 10 * kg + 6.25 * cm - 5 * age + sexTerm;
  let burn: number;
  if (a.measured) {
    burn = a.measured;
    lines.push({ title: 'What you burn in a day', sum: 'Measured from your own food log and weight', result: `${n0(burn)} kcal`, why: 'This replaces the formula, because it comes from you.', source: 'measured' });
  } else {
    burn = rest * a.activity;
    lines.push({ title: 'Burned at rest', sum: `10 × ${kg} kg + 6.25 × ${cm} cm − 5 × ${age} years ${sexTerm < 0 ? '−' : '+'} ${Math.abs(sexTerm)}`, result: `${n0(rest)} kcal`, why: a.sex === 'other' ? 'The last number is halfway between the ones for men (+5) and women (−161).' : 'What your body uses lying still all day.', source: 'rest' });
    lines.push({ title: 'With your day added', sum: `${n0(rest)} × ${a.activity}`, result: `${n0(burn)} kcal`, why: 'Your activity level. This is the biggest guess in the sum.', source: 'activity' });
  }
  let kcal = burn;
  if (goal === 'lose') {
    const week = (kg * a.pace) / 100, want = (week * 7700) / 7, cut = Math.min(want, burn * 0.25);
    kcal = burn - cut;
    lines.push({ title: 'To lose fat', sum: cut < want ? `${n0(burn)} − 25%` : `${n0(burn)} − (${week.toFixed(2)} kg × 7,700 ÷ 7 days)`, result: `${n0(kcal)} kcal`, why: cut < want ? 'Never more than a quarter less than you burn.' : 'A kilo of body weight holds about 7,700 kcal. Slower loss keeps more muscle; up to 1% a week is the usual limit for lifters.', source: 'lose' });
    const floor = Math.max(a.sex === 'female' ? LOWEST : 1500, 0);
    if (floor >= burn) return { lines, stop: `You burn about ${n0(burn)} kcal a day, and Gradus doesn’t suggest eating less than ${n0(floor)}. So there’s no safe room to cut. Choose Maintain, or ask a doctor or dietitian.` };
    if (kcal < floor) { kcal = floor; lines.push({ title: 'Lower limit', sum: `Not below ${n0(floor)} kcal`, result: `${n0(floor)} kcal`, why: 'Going lower is for medical care only.', source: 'floor' }); }
  } else if (goal === 'gain') {
    kcal = burn + a.pace;
    lines.push({ title: 'To gain muscle', sum: `${n0(burn)} + ${a.pace}`, result: `${n0(kcal)} kcal`, why: 'Starting small keeps fat gain down. About 360–480 kcal extra is the suggested start; nobody knows the exact best number.', source: 'gain' });
  }
  kcal = r10(kcal);
  const split = a.style === 'own' ? a.split : styleOf(a.style)?.split;
  if (split) {
    const m = grams(kcal, split), name = a.style === 'own' ? 'Your own split' : styleOf(a.style)!.name;
    lines.push({ title: 'Protein', sum: `${split.protein}% of ${n0(kcal)} kcal ÷ 4`, result: `${m.protein} g`, why: `${name}. That’s ${(m.protein / kg).toFixed(1)} g for each kg you weigh.` });
    lines.push({ title: 'Carbs', sum: `${split.carbs}% of ${n0(kcal)} kcal ÷ 4`, result: `${m.carbs} g`, why: 'A gram of carbs or protein has 4 kcal.' });
    lines.push({ title: 'Fat', sum: `${split.fat}% of ${n0(kcal)} kcal ÷ 9`, result: `${m.fat} g`, why: 'A gram of fat has 9 kcal.' });
    return { target: { kcal, ...m }, lines, cautions: cautions(m, kcal, kg), maintenance: Math.round(burn) };
  }
  const perKg = goal === 'lose' ? 2 : goal === 'gain' ? 1.8 : 1.6, leanKg = Math.min(kg, 30 * (cm / 100) ** 2), protein = Math.round(perKg * leanKg);
  lines.push({ title: 'Protein', sum: `${perKg} g × ${leanKg < kg ? `${Math.round(leanKg)} kg (your weight at a BMI of 30)` : `${kg} kg`}`, result: `${protein} g`, why: goal === 'lose' ? 'Above the 1.6 g where gains level off, because eating less puts muscle at risk.' : goal === 'gain' ? 'Gains level off at about 1.6 g on average, so this leaves a margin.' : 'Above this, extra protein added no more muscle on average.', source: 'protein' });
  const fat = Math.round((kcal * 0.3) / 9), carbs = Math.max(0, Math.round((kcal - 4 * protein - 9 * fat) / 4));
  lines.push({ title: 'Fat', sum: `30% of ${n0(kcal)} kcal ÷ 9`, result: `${fat} g`, why: 'The European reference range is 20–35%.', source: 'fat' });
  lines.push({ title: 'Carbs', sum: 'Whatever is left ÷ 4', result: `${carbs} g`, why: 'They fuel your training. Swap between carbs and fat as you like; the calories and protein matter more.' });
  return { target: { kcal, protein, fat, carbs }, lines, maintenance: Math.round(burn) };
}

export interface Measured { kcal?: number; days: number; weighIns: number; span: number; eaten?: number; perWeek?: number }
export const NEED = { span: 28, days: 21, weighIns: 8 };
/** What someone really burns: what they ate, minus what went into (or came out of) their body weight. Uses a straight line through the last 5 weeks. */
export function measure(eaten: Map<string, number>, weights: { day: string; kg: number }[], now: string): Measured {
  const from = addDays(now, -35), w = weights.filter((x) => x.day >= from && x.day <= now).sort((a, b) => a.day.localeCompare(b.day));
  const idx = (d: string) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5), span = w.length ? idx(w.at(-1)!.day) - idx(w[0].day) : 0;
  const days = w.length ? [...eaten].filter(([d, k]) => d >= w[0].day && d < (w.at(-1)!.day) && k >= 800) : [], out: Measured = { days: days.length, weighIns: w.length, span };
  if (span < NEED.span || days.length < NEED.days || w.length < NEED.weighIns) return out;
  const xs = w.map((x) => idx(x.day)), mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = w.reduce((a, b) => a + b.kg, 0) / w.length;
  const slope = w.reduce((s, x, i) => s + (xs[i] - mx) * (x.kg - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0), avg = days.reduce((s, [, k]) => s + k, 0) / days.length;
  const kcal = r10(avg - slope * 7700);
  return { ...out, kcal: kcal >= LOWEST && kcal <= 7000 ? kcal : undefined, eaten: Math.round(avg), perWeek: Math.round(slope * 7 * 100) / 100 };
}
