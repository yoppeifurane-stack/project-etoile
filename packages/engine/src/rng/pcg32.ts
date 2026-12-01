/**
 * PCG32 (PCG-XSH-RR 64/32) — the only source of randomness in the engine.
 *
 * Implemented with 32-bit halves and 16-bit limbs so that every operation is exact in
 * IEEE-754 doubles. The result is bit-identical on V8 (Node, Windows WebView2) and
 * JavaScriptCore (macOS WKWebView, Bun).
 *
 * Reference: M.E. O'Neill, "PCG: A Family of Simple Fast Space-Efficient Statistically Good
 * Algorithms for Random Number Generation" — pcg32_srandom_r / pcg32_random_r.
 *
 * @see docs/03_football_engine.md §1.3
 * @see docs/07_tech_architecture.md §5
 */

const U32 = 0x1_0000_0000;
const MASK64 = (1n << 64n) - 1n;

// Multiplier 6364136223846793005 = 0x5851F42D_4C957F2D
const MUL_HI = 0x5851f42d;
const MUL_LO = 0x4c957f2d;
const MUL_LO_0 = MUL_LO & 0xffff;
const MUL_LO_1 = MUL_LO >>> 16;

/** A serializable snapshot of the generator (for save/restore and debugging). */
export interface Pcg32State {
  readonly stateHi: number;
  readonly stateLo: number;
  readonly incHi: number;
  readonly incLo: number;
}

export class Pcg32 {
  private stateHi = 0;
  private stateLo = 0;
  private incHi = 0;
  private incLo = 1;

  /**
   * Equivalent to pcg32_srandom_r(initState, initSeq).
   * Different `initSeq` values give independent streams for the same `initState`.
   */
  static seeded(initState: bigint, initSeq: bigint): Pcg32 {
    const rng = new Pcg32();
    const inc = ((BigInt.asUintN(64, initSeq) << 1n) | 1n) & MASK64;
    rng.incHi = Number(inc >> 32n);
    rng.incLo = Number(inc & 0xffff_ffffn);
    rng.stateHi = 0;
    rng.stateLo = 0;
    rng.step();
    const s = BigInt.asUintN(64, initState);
    rng.add64(Number(s >> 32n), Number(s & 0xffff_ffffn));
    rng.step();
    return rng;
  }

  static fromState(snapshot: Pcg32State): Pcg32 {
    const rng = new Pcg32();
    rng.stateHi = snapshot.stateHi >>> 0;
    rng.stateLo = snapshot.stateLo >>> 0;
    rng.incHi = snapshot.incHi >>> 0;
    rng.incLo = snapshot.incLo >>> 0;
    return rng;
  }

  snapshot(): Pcg32State {
    return { stateHi: this.stateHi, stateLo: this.stateLo, incHi: this.incHi, incLo: this.incLo };
  }

  /** Next 32-bit unsigned integer (pcg32_random_r). */
  nextU32(): number {
    const hi = this.stateHi;
    const lo = this.stateLo;
    this.step();
    // xorshifted = ((old >> 18) ^ old) >> 27   (low 32 bits)
    const shLo = ((lo >>> 18) | (hi << 14)) >>> 0;
    const shHi = hi >>> 18;
    const xLo = (shLo ^ lo) >>> 0;
    const xHi = (shHi ^ hi) >>> 0;
    const xorshifted = ((xLo >>> 27) | (xHi << 5)) >>> 0;
    const rot = hi >>> 27; // old >> 59
    return ((xorshifted >>> rot) | (xorshifted << ((32 - rot) & 31))) >>> 0;
  }

  /** state = state * MUL + inc  (mod 2^64) */
  private step(): void {
    const aHi = this.stateHi;
    const aLo = this.stateLo;

    // Full 64-bit product of aLo * MUL_LO using 16-bit limbs (all intermediates < 2^53).
    const a0 = aLo & 0xffff;
    const a1 = aLo >>> 16;
    const p00 = a0 * MUL_LO_0;
    const p01 = a0 * MUL_LO_1;
    const p10 = a1 * MUL_LO_0;
    const p11 = a1 * MUL_LO_1;
    const mid = p01 + p10;
    const lowFull = p00 + (mid % 0x10000) * 0x10000;
    const lo32 = lowFull % U32;
    const carry = (lowFull - lo32) / U32;
    const hiFromLo = p11 + Math.floor(mid / 0x10000) + carry;

    // Cross terms only contribute to the high word (mod 2^32).
    const cross = (Math.imul(aHi, MUL_LO) + Math.imul(aLo, MUL_HI)) | 0;
    this.stateHi = (hiFromLo + cross) >>> 0;
    this.stateLo = lo32 >>> 0;
    this.add64(this.incHi, this.incLo);
  }

  private add64(bHi: number, bLo: number): void {
    const lo = this.stateLo + bLo;
    const carry = lo >= U32 ? 1 : 0;
    this.stateLo = lo >>> 0;
    this.stateHi = (this.stateHi + bHi + carry) >>> 0;
  }
}
