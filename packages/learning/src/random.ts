/**
 * A small seeded generator for building questions (which distractors, in which order). The
 * learning package does not use the engine's PCG32 stream: questions are not part of a match and
 * only need to be repeatable in tests. @see docs/02 §10.2
 */
export interface Random {
  /** A float in [0, 1). */
  next(): number;
}

/** mulberry32 from a 32-bit seed. */
export function seededRandom(seed: number): Random {
  let a = seed >>> 0;
  return {
    next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

/** A string's 32-bit hash (FNV-1a), to seed a question from its card. */
export function hashSeed(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Fisher–Yates shuffle (a copy). */
export function shuffled<T>(xs: readonly T[], r: Random): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r.next() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
