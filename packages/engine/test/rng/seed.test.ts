import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatSeed, hash64, parseSeed } from '../../src/rng/seed.ts';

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
