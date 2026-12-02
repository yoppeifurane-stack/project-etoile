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

const TAG_STRING = 0x01;
const TAG_INT = 0x02;

export function hash64(...parts: readonly SeedPart[]): bigint {
  // FNV-1a 64 on two 32-bit halves (T2-17: the same numbers as BigInt arithmetic, much faster).
  // Prime 2^40 + 0x1b3: h × P = h × 0x1b3 + (lo × 2^8) × 2^32. Every product stays below 2^53.
  let hi = 0xcbf29ce4;
  let lo = 0x84222325;
  const feed = (byte: number): void => {
    lo = (lo ^ (byte & 0xff)) >>> 0;
    const t = lo * 0x1b3;
    const carry = Math.floor(t / 0x100000000);
    const nextHi = hi * 0x1b3 + lo * 0x100 + carry;
    lo = t >>> 0;
    hi = nextHi >>> 0;
  };
  for (const part of parts) {
    if (typeof part === 'string') {
      feed(TAG_STRING);
      // UTF-8 by hand (no TextEncoder): the length first, then the bytes (no array built).
      feedU32(feed, utf8Length(part));
      feedUtf8(feed, part);
    } else {
      const v = toU64(part);
      feed(TAG_INT);
      const vlo = Number(v & 0xffffffffn);
      const vhi = Number(v >> 32n);
      for (let i = 0; i < 4; i++) feed((vlo >>> (8 * i)) & 0xff);
      for (let i = 0; i < 4; i++) feed((vhi >>> (8 * i)) & 0xff);
    }
  }
  return splitMix64((BigInt(hi) << 32n) | BigInt(lo));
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

function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 4;
        i++;
      } else n += 3;
    } else n += 3;
  }
  return n;
}

/** Feeds the UTF-8 bytes of `s` (the same bytes as `utf8`). */
function feedUtf8(feed: (b: number) => void, s: string): void {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) {
      feed(c);
      continue;
    }
    let cp = c;
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        cp = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      }
    }
    if (cp < 0x800) {
      feed(0xc0 | (cp >> 6));
      feed(0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      feed(0xe0 | (cp >> 12));
      feed(0x80 | ((cp >> 6) & 0x3f));
      feed(0x80 | (cp & 0x3f));
    } else {
      feed(0xf0 | (cp >> 18));
      feed(0x80 | ((cp >> 12) & 0x3f));
      feed(0x80 | ((cp >> 6) & 0x3f));
      feed(0x80 | (cp & 0x3f));
    }
  }
}
