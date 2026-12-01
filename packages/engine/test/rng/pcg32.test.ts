import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Pcg32 } from '../../src/rng/pcg32.ts';

/** Straightforward BigInt implementation of pcg32_srandom_r / pcg32_random_r (slow, obviously correct). */
class ReferencePcg32 {
  private state = 0n;
  private readonly inc: bigint;
  private static readonly M = (1n << 64n) - 1n;
  constructor(initState: bigint, initSeq: bigint) {
    this.inc = ((initSeq << 1n) | 1n) & ReferencePcg32.M;
    this.step();
    this.state = (this.state + initState) & ReferencePcg32.M;
    this.step();
  }
  private step(): void {
    this.state = (this.state * 6364136223846793005n + this.inc) & ReferencePcg32.M;
  }
  next(): number {
    const old = this.state;
    this.step();
    const xorshifted = Number((((old >> 18n) ^ old) >> 27n) & 0xffffffffn);
    const rot = Number(old >> 59n);
    return ((xorshifted >>> rot) | (xorshifted << ((32 - rot) & 31))) >>> 0;
  }
}

describe('Pcg32', () => {
  it('matches the published pcg32 demo output for seed (42, 54)', () => {
    const rng = Pcg32.seeded(42n, 54n);
    const expected = [0xa15c02b7, 0x7b47f409, 0xba1d3330, 0x83d2f293, 0xbfa4784b, 0xcbed606e];
    for (const e of expected) assert.equal(rng.nextU32(), e);
  });

  it('is bit-identical to a BigInt reference implementation', () => {
    const M = (1n << 64n) - 1n;
    const seeds: [bigint, bigint][] = [
      [0n, 0n],
      [M, M],
      [1n, 2n],
      [0x853c49e6748fea9bn, 0xda3e39cb94b95bdbn],
    ];
    let s = 0x1234_5678_9abc_def0n;
    for (let i = 0; i < 40; i++) {
      s = (s * 6364136223846793005n + 1442695040888963407n) & M;
      const t = (s ^ (s >> 29n)) & M;
      seeds.push([s, t]);
    }
    for (const [state, seq] of seeds) {
      const fast = Pcg32.seeded(state, seq);
      const ref = new ReferencePcg32(state, seq);
      for (let i = 0; i < 1000; i++) assert.equal(fast.nextU32(), ref.next(), `seed ${state},${seq} draw ${i}`);
    }
  });

  it('restores from a snapshot and continues identically', () => {
    const a = Pcg32.seeded(7n, 11n);
    for (let i = 0; i < 100; i++) a.nextU32();
    const b = Pcg32.fromState(a.snapshot());
    for (let i = 0; i < 100; i++) assert.equal(a.nextU32(), b.nextU32());
  });

  it('gives different sequences for different streams of the same seed', () => {
    const a = Pcg32.seeded(99n, 1n);
    const b = Pcg32.seeded(99n, 2n);
    let same = 0;
    for (let i = 0; i < 1000; i++) if (a.nextU32() === b.nextU32()) same++;
    assert.ok(same < 3, `too many collisions: ${same}`);
  });
});
