/**
 * Deterministic math (dmath).
 *
 * `Math.exp`, `Math.log`, `Math.pow`, trigonometric functions and `**` are
 * "implementation-approximated" in ECMAScript, so their last bits may differ between V8 and
 * JavaScriptCore. The engine must produce bit-identical results on macOS (WKWebView /
 * JavaScriptCore) and Windows (WebView2 / V8), so it uses these functions instead.
 *
 * Only +, -, *, /, comparisons, Math.round/floor/abs/sqrt and exact bit manipulation are used —
 * all of which are exactly specified by IEEE-754 / ECMAScript.
 *
 * Accuracy: relative error below ~1e-15 over the normal range (tested against Math.exp/log).
 *
 * @see docs/07_tech_architecture.md §5
 */

const LN2_HI = 6.93147180369123816490e-1; // upper bits of ln(2) (fdlibm)
const LN2_LO = 1.90821492927058770002e-10; // ln(2) - LN2_HI
const INV_LN2 = 1.44269504088896338700e0;
const SQRT2 = 1.4142135623730951;
const EXP_OVERFLOW = 709.782712893384;
const EXP_UNDERFLOW = -745.1332191019411;

// 1/n! for n = 2..13 (Taylor series of e^r for |r| <= ln2/2)
const INV_FACT: readonly number[] = [
  0.5,
  1.6666666666666666e-1,
  4.1666666666666664e-2,
  8.333333333333333e-3,
  1.388888888888889e-3,
  1.984126984126984e-4,
  2.48015873015873e-5,
  2.7557319223985893e-6,
  2.755731922398589e-7,
  2.505210838544172e-8,
  2.08767569878681e-9,
  1.6059043836821613e-10,
];

const buf = new DataView(new ArrayBuffer(8));

/** Exact 2^k for integer k in [-1022, 1023]. */
function pow2(k: number): number {
  buf.setUint32(0, ((k + 1023) << 20) >>> 0, false); // big-endian: high word first
  buf.setUint32(4, 0, false);
  return buf.getFloat64(0, false);
}

/** Multiplies by 2^k for any integer k (exact unless the result is subnormal/overflows). */
function scale2(x: number, k: number): number {
  if (k > 1023) return x * pow2(1023) * pow2(k - 1023);
  if (k < -1022) return x * pow2(-1022) * pow2(k + 1022);
  return x * pow2(k);
}

export function exp(x: number): number {
  if (x !== x) return Number.NaN;
  if (x > EXP_OVERFLOW) return Number.POSITIVE_INFINITY;
  if (x < EXP_UNDERFLOW) return 0;
  if (x === 0) return 1;
  const k = Math.round(x * INV_LN2);
  const r = x - k * LN2_HI - k * LN2_LO; // |r| <= ~0.3466 (Cody–Waite reduction)
  // Horner form of 1 + r + r^2/2! + ... + r^13/13!
  let p = INV_FACT[11]!;
  for (let i = 10; i >= 0; i--) p = p * r + INV_FACT[i]!;
  p = 1 + r + r * r * p;
  return scale2(p, k);
}

export function log(x: number): number {
  if (x !== x || x < 0) return Number.NaN;
  if (x === 0) return Number.NEGATIVE_INFINITY;
  if (x === Number.POSITIVE_INFINITY) return x;
  if (x === 1) return 0;

  buf.setFloat64(0, x, false);
  let hi = buf.getUint32(0, false);
  let lo = buf.getUint32(4, false);
  let e = (hi >>> 20) - 1023;
  if (e === -1023) {
    // subnormal: normalize by 2^54
    buf.setFloat64(0, x * pow2(54), false);
    hi = buf.getUint32(0, false);
    lo = buf.getUint32(4, false);
    e = (hi >>> 20) - 1023 - 54;
  }
  // mantissa m in [1, 2)
  buf.setUint32(0, ((hi & 0x000fffff) | 0x3ff00000) >>> 0, false);
  buf.setUint32(4, lo, false);
  let m = buf.getFloat64(0, false);
  if (m > SQRT2) {
    m = m / 2;
    e += 1;
  }
  // log(m) = 2 * atanh(s), s = (m-1)/(m+1), |s| <= 0.1716
  const s = (m - 1) / (m + 1);
  const s2 = s * s;
  let t = 1 / 21;
  for (let n = 19; n >= 3; n -= 2) t = t * s2 + 1 / n;
  const logm = 2 * s + 2 * s * s2 * t;
  return e * LN2_HI + (e * LN2_LO + logm);
}

/** Logistic function 1 / (1 + e^-x), computed without overflow. */
export function sigmoid(x: number): number {
  if (x >= 0) return 1 / (1 + exp(-x));
  const z = exp(x);
  return z / (1 + z);
}

/** Inverse of sigmoid: ln(p / (1 - p)). */
export function logit(p: number): number {
  return log(p / (1 - p));
}

export function clamp(x: number, min: number, max: number): number {
  return x < min ? min : x > max ? max : x;
}
