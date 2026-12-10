/**
 * The still pictures' motion (ADR-024, docs/06 §3.3, T18-01): the slow zoom, the breath, the light
 * running across, the shakes, the flash and the confetti. Moved here from the study session (T17-05),
 * which uses them as before (its look unchanged). 「動きを減らす」 has none of them.
 * @see docs/06_ui_ux.md §3.3
 */
import type { CSSProperties } from 'react';

/** Whether motion is to be left out (the setting or the OS). @see docs/06 §7 */
export const reducedMotion = (): boolean =>
  (typeof document !== 'undefined' && document.documentElement.dataset['motion'] === 'reduce') ||
  (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

/** The CSS classes of the still pictures' motion (screens.css; off under 「動きを減らす」). */
export const MOTION_CLASS = { zoom: 'fx-zoom', breathe: 'fx-breathe', shine: 'fx-shine' } as const;

/**
 * The shakes (T17-05): small (2px, 0.15s), big (6px, 0.3s), a soft sway sideways (0.4s); the
 * training's miss a smaller sway (3px, 0.3s, T24-03). Web Animations: never blocks a tap.
 */
export type ShakeKind = 'RIGHT' | 'BIG' | 'WRONG' | 'SOFT';
export const SHAKES: Readonly<
  Record<ShakeKind, { readonly frames: readonly string[]; readonly ms: number }>
> = {
  RIGHT: { frames: ['0,0', '0,-2px', '0,2px', '0,0'], ms: 150 },
  BIG: { frames: ['0,0', '-6px,3px', '6px,-3px', '-4px,2px', '3px,-1px', '0,0'], ms: 300 },
  WRONG: { frames: ['0,0', '-8px,0', '6px,0', '-3px,0', '0,0'], ms: 400 },
  // The training's miss (T24-03): a small sway sideways.
  SOFT: { frames: ['0,0', '-3px,0', '2px,0', '0,0'], ms: 300 },
};

/** Shakes an element (nothing under 「動きを減らす」). @see docs/06 §3.3 */
export function shake(el: HTMLElement | null, kind: ShakeKind): void {
  if (reducedMotion() || !el || typeof el.animate !== 'function') return;
  const k = SHAKES[kind];
  el.animate(
    k.frames.map((f) => ({ transform: `translate(${f})` })),
    { duration: k.ms, easing: 'ease-in-out' },
  );
}

/** The confetti's pieces: gold falling, bubbles rising (fixed places). */
export const CONFETTI = Array.from({ length: 36 }, (_, i) => ({
  bubble: i % 3 === 0,
  x: (i * 37 + 11) % 100,
  delay: (i % 6) * 0.08,
  turn: (i * 53) % 360,
  size: 6 + ((i * 7) % 7),
}));

/** Confetti over the screen (gold and bubbles; `gold` only for the gold). Nothing under 「動きを減らす」. */
export function Confetti({
  className = 'fx-confetti',
  bubbles = true,
}: {
  className?: string;
  bubbles?: boolean;
}) {
  if (reducedMotion()) return null;
  return (
    <div className={className} aria-hidden="true">
      {CONFETTI.filter((c) => bubbles || !c.bubble).map((c, i) => (
        <i
          key={i}
          className={c.bubble ? 'bubble' : 'gold'}
          style={
            {
              left: `${c.x}%`,
              width: c.size,
              height: c.bubble ? c.size : c.size * 0.45,
              animationDelay: `${c.delay}s`,
              ['--turn' as string]: `${c.turn}deg`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

/** A white flash (keyed: a new key flashes again). Hidden under 「動きを減らす」 by the CSS. */
export function Flash({ className = 'fx-flash' }: { className?: string }) {
  return <div className={className} aria-hidden="true" />;
}
