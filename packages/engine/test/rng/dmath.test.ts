import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clamp, exp, log, logit, sigmoid } from '../../src/rng/dmath.ts';

function relErr(a: number, b: number): number {
  if (a === b) return 0;
  return Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), Number.MIN_VALUE);
}

describe('dmath.exp', () => {
  it('matches Math.exp within 1e-15 relative error', () => {
    let worst = 0;
    for (let i = -7000; i <= 7000; i++) {
      const x = i / 10 + 0.0123; // -700..700
      worst = Math.max(worst, relErr(exp(x), Math.exp(x)));
    }
    for (let i = -5000; i <= 5000; i++) {
      const x = i / 1000; // engine's typical logit range
      worst = Math.max(worst, relErr(exp(x), Math.exp(x)));
    }
    assert.ok(worst < 1e-15, `worst relative error ${worst}`);
  });

  it('handles special values', () => {
    assert.equal(exp(0), 1);
    assert.equal(exp(-0), 1);
    assert.ok(Number.isNaN(exp(Number.NaN)));
    assert.equal(exp(Number.POSITIVE_INFINITY), Number.POSITIVE_INFINITY);
    assert.equal(exp(Number.NEGATIVE_INFINITY), 0);
    assert.equal(exp(710), Number.POSITIVE_INFINITY);
    assert.equal(exp(-746), 0);
    assert.ok(exp(709.7) > 1e308);
    assert.ok(exp(-744) > 0); // subnormal result
  });
});

describe('dmath.log', () => {
  it('matches Math.log within 1e-15 relative error (and tiny absolute error near 1)', () => {
    let worst = 0;
    const check = (x: number): void => {
      const a = log(x);
      const b = Math.log(x);
      const err = Math.abs(b) < 1e-3 ? Math.abs(a - b) : relErr(a, b);
      worst = Math.max(worst, err);
    };
    for (let i = 1; i <= 20000; i++) check(i / 1000);
    for (let i = -300; i <= 300; i++) check(1.2345 * 10 ** i);
    for (let i = 1; i <= 1000; i++) check(1 + i * 1e-6);
    assert.ok(worst < 1e-15, `worst error ${worst}`);
  });

  it('handles special values and subnormals', () => {
    assert.equal(log(1), 0);
    assert.equal(log(0), Number.NEGATIVE_INFINITY);
    assert.ok(Number.isNaN(log(-1)));
    assert.ok(Number.isNaN(log(Number.NaN)));
    assert.equal(log(Number.POSITIVE_INFINITY), Number.POSITIVE_INFINITY);
    assert.ok(relErr(log(Number.MIN_VALUE), Math.log(Number.MIN_VALUE)) < 1e-15);
    assert.ok(relErr(log(Number.MAX_VALUE), Math.log(Number.MAX_VALUE)) < 1e-15);
  });

  it('is the inverse of exp', () => {
    for (let i = -400; i <= 400; i++) {
      const x = i / 10;
      assert.ok(Math.abs(log(exp(x)) - x) < 1e-13 * Math.max(1, Math.abs(x)));
    }
  });
});

describe('sigmoid / logit / clamp', () => {
  it('sigmoid is bounded, monotonic and symmetric', () => {
    let prev = -1;
    for (let i = -400; i <= 400; i++) {
      const x = i / 10;
      const s = sigmoid(x);
      assert.ok(s >= 0 && s <= 1);
      assert.ok(s >= prev);
      prev = s;
      assert.ok(Math.abs(sigmoid(-x) - (1 - s)) < 1e-15);
    }
    assert.equal(sigmoid(0), 0.5);
    assert.equal(sigmoid(1000), 1);
    assert.equal(sigmoid(-1000), 0);
  });

  it('logit inverts sigmoid', () => {
    for (let i = -80; i <= 80; i++) {
      const x = i / 10;
      assert.ok(Math.abs(logit(sigmoid(x)) - x) < 1e-12);
    }
  });

  it('clamp', () => {
    assert.equal(clamp(5, 1, 3), 3);
    assert.equal(clamp(-5, 1, 3), 1);
    assert.equal(clamp(2, 1, 3), 2);
  });
});
