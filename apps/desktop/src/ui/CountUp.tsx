/**
 * A number that counts up to its value (T11-05, docs/06 §4.15): the points earned rise from 0 in
 * about 0.7 s, so a good result is felt. With less motion (the OS or the game's setting, T7-05) it is
 * the value at once. The value itself is what assistive technology reads (the label is the caller's).
 * @see docs/06_ui_ux.md §4.15
 */
import { useEffect, useState } from 'react';

const reduced = () =>
  document.documentElement.dataset['motion'] === 'reduce' ||
  (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

export function CountUp({ to, ms = 700, format = String }: { to: number; ms?: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(() => (to <= 0 || reduced() || typeof requestAnimationFrame !== 'function' ? to : 0));
  useEffect(() => {
    if (to <= 0 || reduced() || typeof requestAnimationFrame !== 'function') {
      setShown(to);
      return;
    }
    let frame = 0;
    let start: number | null = null;
    const tick = (now: number) => {
      start ??= now;
      const k = Math.min(1, (now - start) / ms);
      // Ease out; steps of 0.5 (the points' own step), the last frame exact.
      setShown(k >= 1 ? to : Math.floor(to * (1 - (1 - k) ** 3) * 2) / 2);
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to, ms]);
  return <>{format(shown)}</>;
}
