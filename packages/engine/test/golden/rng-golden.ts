/**
 * Golden digest of the engine's random and math primitives.
 *
 * The digest covers raw bits of floats, so any difference between JavaScript engines
 * (V8 vs JavaScriptCore) or any accidental change to the algorithms changes it.
 * Uses no host APIs so it can run under Node, Bun and browsers.
 */
import { createRng } from '../../src/rng/rng.ts';
import { exp, log, sigmoid } from '../../src/rng/dmath.ts';
import { hash64 } from '../../src/rng/seed.ts';

const view = new DataView(new ArrayBuffer(8));
const MASK64 = (1n << 64n) - 1n;

export function rngGoldenDigest(): string {
  let h = 0xcbf29ce484222325n;
  const feedNumber = (x: number): void => {
    view.setFloat64(0, x, false);
    for (let i = 0; i < 8; i++) {
      h ^= BigInt(view.getUint8(i));
      h = (h * 0x100000001b3n) & MASK64;
    }
  };

  const rng = createRng(hash64('PROJECT ÉTOILE', 'golden'), 'sim');
  for (let i = 0; i < 1000; i++) feedNumber(rng.next());
  for (let i = 0; i < 1000; i++) feedNumber(rng.normal(0, 1));
  for (let i = 0; i < 1000; i++) feedNumber(rng.exponential(10));
  for (let i = 0; i < 1000; i++) feedNumber(rng.int(1, 100));
  for (let i = 0; i < 1000; i++) feedNumber(rng.weightedIndex([1, 2, 3, 4]));
  for (let i = -500; i <= 500; i++) feedNumber(exp(i / 7.3));
  for (let i = 1; i <= 1000; i++) feedNumber(log(i / 3.7));
  for (let i = -500; i <= 500; i++) feedNumber(sigmoid(i / 37));
  return h.toString(16).padStart(16, '0');
}
