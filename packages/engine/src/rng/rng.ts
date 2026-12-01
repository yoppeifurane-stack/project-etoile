/**
 * The engine's random number interface. Every random draw in the engine goes through an `Rng`
 * passed in explicitly — never `Math.random`.
 *
 * Streams: one match uses separate, independent streams (e.g. 'sim' for the simulation and
 * 'commentary' for text variation) so that changing commentary wording never changes results.
 *
 * @see docs/03_football_engine.md §1.3, §13.3
 */

import { log } from './dmath.ts';
import { Pcg32, type Pcg32State } from './pcg32.ts';
import { hash64, type SeedPart } from './seed.ts';

const TWO_POW_26 = 67108864;
const TWO_POW_53 = 9007199254740992;

export interface Rng {
  /** Uniform 32-bit unsigned integer. */
  nextU32(): number;
  /** Uniform float in [0, 1) with 53 bits of precision. */
  next(): number;
  /** Uniform float in [min, max). */
  uniform(min: number, max: number): number;
  /** Uniform integer in [min, max] (both inclusive). */
  int(min: number, max: number): number;
  /** true with probability p. */
  chance(p: number): boolean;
  /** Normal distribution (Marsaglia polar method; uses only dmath.log and Math.sqrt). */
  normal(mean?: number, sd?: number): number;
  /** Exponential distribution with the given mean. */
  exponential(mean: number): number;
  /** Uniformly chosen element. */
  pick<T>(items: readonly T[]): T;
  /** Index chosen with probability proportional to weights (weights >= 0, sum > 0). */
  weightedIndex(weights: readonly number[]): number;
  /** Snapshot for save/restore. */
  snapshot(): RngSnapshot;
}

export interface RngSnapshot {
  readonly pcg: Pcg32State;
  readonly spareNormal: number | null;
}

/**
 * Creates an independent stream for (seed, stream).
 * `stream` is hashed, so readable labels like 'sim' or 'commentary' can be used.
 */
export function createRng(seed: bigint, stream: SeedPart = 'default'): Rng {
  return new PcgRng(Pcg32.seeded(seed, hash64('stream', stream)));
}

export function restoreRng(snapshot: RngSnapshot): Rng {
  const rng = new PcgRng(Pcg32.fromState(snapshot.pcg));
  rng.spare = snapshot.spareNormal;
  return rng;
}

class PcgRng implements Rng {
  spare: number | null = null;
  private readonly pcg: Pcg32;

  constructor(pcg: Pcg32) {
    this.pcg = pcg;
  }

  nextU32(): number {
    return this.pcg.nextU32();
  }

  next(): number {
    const a = this.pcg.nextU32() >>> 5; // 27 bits
    const b = this.pcg.nextU32() >>> 6; // 26 bits
    return (a * TWO_POW_26 + b) / TWO_POW_53;
  }

  uniform(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  int(min: number, max: number): number {
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || max < min) {
      throw new RangeError(`invalid int range [${min}, ${max}]`);
    }
    const span = max - min + 1;
    if (span <= 0x1_0000_0000) {
      // Rejection sampling for an unbiased result.
      const limit = 0x1_0000_0000 - (0x1_0000_0000 % span);
      let x = this.pcg.nextU32();
      while (x >= limit) x = this.pcg.nextU32();
      return min + (x % span);
    }
    return min + Math.floor(this.next() * span);
  }

  chance(p: number): boolean {
    if (p <= 0) return false;
    if (p >= 1) return true;
    return this.next() < p;
  }

  normal(mean = 0, sd = 1): number {
    if (this.spare !== null) {
      const z = this.spare;
      this.spare = null;
      return mean + sd * z;
    }
    let u: number;
    let v: number;
    let s: number;
    do {
      u = this.next() * 2 - 1;
      v = this.next() * 2 - 1;
      s = u * u + v * v;
    } while (s >= 1 || s === 0);
    const f = Math.sqrt((-2 * log(s)) / s);
    this.spare = v * f;
    return mean + sd * u * f;
  }

  exponential(mean: number): number {
    // 1 - next() is in (0, 1], so log never sees 0.
    return -mean * log(1 - this.next());
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError('pick from empty array');
    return items[this.int(0, items.length - 1)] as T;
  }

  weightedIndex(weights: readonly number[]): number {
    let total = 0;
    for (const w of weights) {
      if (!(w >= 0) || w === Number.POSITIVE_INFINITY) throw new RangeError(`invalid weight: ${w}`);
      total += w;
    }
    if (total <= 0) throw new RangeError('weights must sum to a positive number');
    let target = this.next() * total;
    for (let i = 0; i < weights.length; i++) {
      target -= weights[i]!;
      if (target < 0) return i;
    }
    // Floating-point remainder: return the last index with positive weight.
    for (let i = weights.length - 1; i >= 0; i--) if (weights[i]! > 0) return i;
    return weights.length - 1;
  }

  snapshot(): RngSnapshot {
    return { pcg: this.pcg.snapshot(), spareNormal: this.spare };
  }
}
