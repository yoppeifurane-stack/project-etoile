import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatSeed, hash64, parseSeed, splitMix64 } from '../../src/rng/seed.ts';

describe('hash64', () => {
  it('is deterministic', () => {
    assert.equal(hash64(123n, 'match', 1, 5, 2), hash64(123n, 'match', 1, 5, 2));
  });

  it('distinguishes order, type and content', () => {
    const base = hash64(1n, 'match', 1, 1, 0);
    assert.notEqual(base, hash64(1n, 'match', 1, 1, 1));
    assert.notEqual(base, hash64(1n, 'match', 1, 0, 1));
    assert.notEqual(hash64('1'), hash64(1));
    assert.notEqual(hash64('ab', 'c'), hash64('a', 'bc'));
    assert.notEqual(hash64(), hash64(''));
  });

  it('treats number and bigint of the same value identically', () => {
    assert.equal(hash64(42), hash64(42n));
  });

  it('encodes non-ASCII strings as UTF-8 (independent of host TextEncoder)', () => {
    // Equal strings in different JS representations must hash equally.
    assert.equal(hash64('ÉTOILE'), hash64('ÉTOILE'));
    assert.notEqual(hash64('ÉTOILE'), hash64('ETOILE'));
    assert.notEqual(hash64('étoile'), hash64('étoile')); // precomposed vs combining: different code points
    assert.equal(typeof hash64('日本語🏈'), 'bigint');
  });

  it('returns values within 64 bits', () => {
    for (let i = 0; i < 200; i++) {
      const h = hash64('x', i);
      assert.ok(h >= 0n && h < 1n << 64n);
    }
  });

  it('rejects invalid parts', () => {
    assert.throws(() => hash64(-1));
    assert.throws(() => hash64(1.5));
    assert.throws(() => hash64(-1n));
    assert.throws(() => hash64(1n << 64n));
  });

  it('is pinned (changing it would change every saved match seed)', () => {
    assert.equal(formatSeed(hash64('PROJECT ÉTOILE', 2027, 1, 0)), PINNED);
  });
});

describe('parseSeed / formatSeed', () => {
  it('round-trips 64-bit values', () => {
    for (const v of [0n, 1n, 12345678901234567890n, (1n << 64n) - 1n]) {
      assert.equal(parseSeed(formatSeed(v)), v);
    }
  });
  it('rejects invalid text', () => {
    assert.throws(() => parseSeed('-1'));
    assert.throws(() => parseSeed('abc'));
    assert.throws(() => parseSeed('18446744073709551616'));
  });
});

const PINNED = '3318736464870072024';

describe('hash64 on 32-bit halves (T2-17)', () => {
  /** The plain BigInt FNV-1a 64 + SplitMix64 the engine used before T2-17. */
  const reference = (...parts: (string | bigint | number)[]): bigint => {
    const M = (1n << 64n) - 1n;
    let h = 0xcbf29ce484222325n;
    const feed = (b: number) => {
      h ^= BigInt(b & 0xff);
      h = (h * 0x100000001b3n) & M;
    };
    const u32 = (n: number) => [0, 8, 16, 24].forEach((s) => feed((n >>> s) & 0xff));
    for (const p of parts) {
      if (typeof p === 'string') {
        const bytes = [...new TextEncoder().encode(p)];
        feed(1);
        u32(bytes.length);
        bytes.forEach(feed);
      } else {
        const v = BigInt(p);
        feed(2);
        for (let i = 0n; i < 8n; i++) feed(Number((v >> (i * 8n)) & 0xffn));
      }
    }
    return splitMix64(h);
  };

  it('gives the same numbers as the BigInt version', () => {
    const cases: (string | bigint | number)[][] = [
      [],
      [''],
      ['match', 1n, 2, 'HOME'],
      [0n, (1n << 64n) - 1n, Number.MAX_SAFE_INTEGER],
      ['Étoile — 星 ★ 😀', 42],
      [JSON.stringify({ a: [1, 2, 3], s: 'x'.repeat(500) })],
    ];
    for (let i = 0; i < 200; i++)
      cases.push([(BigInt(i) * 0x9e3779b97f4a7c15n) % (1n << 64n), `k${i}`, i]);
    for (const c of cases)
      assert.equal(hash64(...c), reference(...c), JSON.stringify(c.map(String)));
  });
});
