/**
 * A number that counts from before to after (T11-05; ADR-024 rule 4, docs/06 §3.3, T18-01): the
 * length by the moment's tier (`content/ui/feel.json`), or `ms`; under 「動きを減らす」 (the OS or the
 * game's setting, T7-05) the value at once. Steps of 0.5 (the points' own step), the last frame
 * exact. The value itself is what assistive technology reads (the label is the caller's).
 * @see docs/06_ui_ux.md §3.3, §4.15
 */
import { useEffect, useState } from 'react';
import type { FeelTier } from '@etoile/content';
import { countUpMs } from './feel.ts';
import { reducedMotion } from './motion/index.tsx';

/** The value `k` (0–1) of the way from `from` to `to` (eased out; steps of 0.5; exact at the end). */
export function countAt(from: number, to: number, k: number): number {
  if (k >= 1) return to;
  const v = from + (to - from) * (1 - (1 - k) ** 3);
  return Math.floor(v * 2) / 2;
}

/** A number counting up. @see docs/06 §3.3 */
export function CountUp({ to, from = 0, tier, ms, format = String }: { to: number; from?: number; tier?: FeelTier; ms?: number; format?: (n: number) => string }) {
  const total = ms ?? (tier ? countUpMs(tier) : 700);
  const still = () => to === from || reducedMotion() || typeof requestAnimationFrame !== 'function';
  const [shown, setShown] = useState(() => (still() ? to : from));
  useEffect(() => {
    if (still()) {
      setShown(to);
      return;
    }
    let frame = 0;
    let start: number | null = null;
    const tick = (now: number) => {
      start ??= now;
      const k = Math.min(1, (now - start) / total);
      setShown(countAt(from, to, k));
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to, from, total]);
  return <>{format(shown)}</>;
}
