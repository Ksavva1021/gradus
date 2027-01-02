import { expect, it } from 'vitest';
import { PROGRAMS, programsFor } from '../src/programs';

it('every starter plan trains each workout and has no exercise twice in one', () => {
  for (const p of PROGRAMS) {
    expect(new Set(p.cycle.filter((x) => x !== null))).toEqual(new Set(p.workouts.map((_, i) => i)));
    for (const [, moves] of p.workouts) expect(new Set(moves.map((m) => m[0])).size).toBe(moves.length);
  }
});
it('the plan that fits the week comes first', () => {
  expect(programsFor('gym', 3)[0].key).toBe('full');
  expect(programsFor('gym', 4)[0].key).toBe('split');
  expect(programsFor('gym', 5)[0].key).toBe('ppl');
  expect(programsFor('home', 3).every((p) => p.place === 'home')).toBe(true);
});
