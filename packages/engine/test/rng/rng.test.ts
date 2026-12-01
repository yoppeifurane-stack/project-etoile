import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRng, restoreRng } from '../../src/rng/rng.ts';

const N = 100_000;

function mean(xs: number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}
function variance(xs: number[]): number {
  const m = mean(xs);
  let s = 0;
  for (const x of xs) s += (x - m) * (x - m);
  return s / (xs.length - 1);
}

describe('createRng', () => {
  it('same seed and stream give the same sequence', () => {
    const a = createRng(2027n, 'sim');
    const b = createRng(2027n, 'sim');
    for (let i = 0; i < 1000; i++) assert.equal(a.next(), b.next());
  });

  it('different streams are independent', () => {
    const a = createRng(2027n, 'sim');
    const b = createRng(2027n, 'commentary');
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < N; i++) {
      xs.push(a.next());
      ys.push(b.next());
    }
    const mx = mean(xs);
    const my = mean(ys);
    let cov = 0;
    for (let i = 0; i < N; i++) cov += (xs[i]! - mx) * (ys[i]! - my);
    const corr = cov / (N - 1) / Math.sqrt(variance(xs) * variance(ys));
    assert.ok(Math.abs(corr) < 0.02, `correlation ${corr}`);
  });
});

describe('Rng distributions', () => {
  it('next() is in [0, 1) with mean 0.5 and variance 1/12', () => {
    const rng = createRng(1n);
    const xs: number[] = [];
    for (let i = 0; i < N; i++) {
      const x = rng.next();
      assert.ok(x >= 0 && x < 1);
      xs.push(x);
    }
    assert.ok(Math.abs(mean(xs) - 0.5) < 0.005);
    assert.ok(Math.abs(variance(xs) - 1 / 12) < 0.002);
  });

  it('int() covers the inclusive range uniformly', () => {
    const rng = createRng(2n);
    const counts = new Array<number>(6).fill(0);
    for (let i = 0; i < 60_000; i++) {
      const v = rng.int(1, 6);
      assert.ok(Number.isInteger(v) && v >= 1 && v <= 6);
      counts[v - 1]!++;
    }
    // chi-square with 5 degrees of freedom; 20.5 is p ≈ 0.001
    let chi = 0;
    for (const c of counts) chi += ((c - 10_000) ** 2) / 10_000;
    assert.ok(chi < 20.5, `chi-square ${chi}`);
    assert.equal(rng.int(5, 5), 5);
    assert.throws(() => rng.int(3, 2));
  });

  it('chance() respects probabilities and extremes', () => {
    const rng = createRng(3n);
    let hits = 0;
    for (let i = 0; i < N; i++) if (rng.chance(0.3)) hits++;
    assert.ok(Math.abs(hits / N - 0.3) < 0.006);
    assert.equal(rng.chance(0), false);
    assert.equal(rng.chance(1), true);
  });

  it('normal() has the requested mean and standard deviation', () => {
    const rng = createRng(4n);
    const xs: number[] = [];
    for (let i = 0; i < N; i++) xs.push(rng.normal(2.9, 0.55));
    assert.ok(Math.abs(mean(xs) - 2.9) < 0.01);
    assert.ok(Math.abs(Math.sqrt(variance(xs)) - 0.55) < 0.01);
  });

  it('exponential() has the requested mean and is positive', () => {
    const rng = createRng(5n);
    const xs: number[] = [];
    for (let i = 0; i < N; i++) {
      const x = rng.exponential(12);
      assert.ok(x >= 0 && Number.isFinite(x));
      xs.push(x);
    }
    assert.ok(Math.abs(mean(xs) - 12) < 0.2);
  });

  it('weightedIndex() follows the weights and never picks zero weights', () => {
    const rng = createRng(6n);
    const weights = [1, 0, 3, 6];
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < N; i++) counts[rng.weightedIndex(weights)]!++;
    assert.equal(counts[1], 0);
    assert.ok(Math.abs(counts[0]! / N - 0.1) < 0.005);
    assert.ok(Math.abs(counts[2]! / N - 0.3) < 0.008);
    assert.ok(Math.abs(counts[3]! / N - 0.6) < 0.008);
    assert.throws(() => rng.weightedIndex([0, 0]));
    assert.throws(() => rng.weightedIndex([1, -1]));
  });

  it('pick() returns elements of the array', () => {
    const rng = createRng(7n);
    const items = ['QB', 'RB', 'WR'] as const;
    for (let i = 0; i < 100; i++) assert.ok(items.includes(rng.pick(items)));
    assert.throws(() => rng.pick([]));
  });
});

describe('snapshot / restore', () => {
  it('continues the exact sequence, including a cached normal value', () => {
    const a = createRng(8n, 'sim');
    for (let i = 0; i < 10; i++) a.next();
    a.normal(); // leaves a spare normal cached
    const b = restoreRng(a.snapshot());
    for (let i = 0; i < 50; i++) {
      assert.equal(a.normal(), b.normal());
      assert.equal(a.next(), b.next());
    }
  });
});
