/**
 * Deterministic 64-bit seed derivation.
 *
 * Match seeds are derived from the save's master seed so that a match result never depends on
 * the order in which other matches were simulated:
 *   matchSeed = hash64(masterSeed, 'match', seasonNo, weekNo, matchIndex)
 *
 * Algorithm: FNV-1a 64 over a tagged byte encoding of the parts, finished with the SplitMix64
 * mixer. Strings are encoded as UTF-8 by hand (no TextEncoder) so the engine has no host APIs.
 *
 * @see docs/03_football_engine.md §1.3
 */

export type SeedPart = string | bigint | number;

const MASK64 = (1n << 64n) - 1n;
const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;

const TAG_STRING = 0x01;
const TAG_INT = 0x02;

export function hash64(...parts: readonly SeedPart[]): bigint {
  let h = FNV_OFFSET;
  const feed = (byte: number): void => {
    h ^= BigInt(byte & 0xff);
    h = (h * FNV_PRIME) & MASK64;
  };
  for (const part of parts) {
    if (typeof part === 'string') {
      const bytes = utf8(part);
      feed(TAG_STRING);
      feedU32(feed, bytes.length);
      for (const b of bytes) feed(b);
    } else {
      const v = toU64(part);
      feed(TAG_INT);
      for (let i = 0n; i < 8n; i++) feed(Number((v >> (i * 8n)) & 0xffn));
    }
  }
  return splitMix64(h);
}

/** SplitMix64 finalizer (Steele, Lea, Flood 2014). */
export function splitMix64(x: bigint): bigint {
  let z = (x + 0x9e3779b97f4a7c15n) & MASK64;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return (z ^ (z >> 31n)) & MASK64;
}

/** Parses a 64-bit seed stored as a decimal string (save_meta.master_seed, matches.seed). */
export function parseSeed(text: string): bigint {
  if (!/^\d{1,20}$/.test(text)) throw new RangeError(`invalid seed: ${text}`);
  const v = BigInt(text);
  if (v > MASK64) throw new RangeError(`seed out of 64-bit range: ${text}`);
  return v;
}

export function formatSeed(seed: bigint): string {
  return BigInt.asUintN(64, seed).toString(10);
}

function toU64(part: bigint | number): bigint {
  if (typeof part === 'number') {
    if (!Number.isSafeInteger(part) || part < 0) {
      throw new RangeError(`seed part must be a non-negative safe integer: ${part}`);
    }
    return BigInt(part);
  }
  if (part < 0n || part > MASK64) throw new RangeError(`seed part out of 64-bit range: ${part}`);
  return part;
}

function feedU32(feed: (b: number) => void, n: number): void {
  feed(n & 0xff);
  feed((n >>> 8) & 0xff);
  feed((n >>> 16) & 0xff);
  feed((n >>> 24) & 0xff);
}

function utf8(s: string): number[] {
  const out: number[] = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return out;
}
