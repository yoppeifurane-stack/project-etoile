/**
 * A small property-test helper (docs/03 §14.3 invariants): runs a property over generated
 * inputs from a fixed seed, so a failure always reproduces. Used instead of fast-check to keep
 * the pure TypeScript packages dependency-free (CLAUDE.md); the case index and seed are in the
 * failure message.
 */
import { createRng, type Rng } from '../../src/index.ts';

export type Gen<T> = (rng: Rng) => T;

/** Runs `prop` on `runs` generated values; rethrows with the case number on failure. */
export function forAll<T>(name: string, gen: Gen<T>, runs: number, prop: (value: T) => void): void {
  const rng = createRng(20260101n, `property-${name}`);
  for (let i = 0; i < runs; i++) {
    const value = gen(rng);
    try {
      prop(value);
    } catch (e) {
      throw new Error(`${name}: case ${i} failed (${(e as Error).message})`, { cause: e });
    }
  }
}
