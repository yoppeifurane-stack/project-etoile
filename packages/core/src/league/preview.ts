/**
 * The pre-match estimate on the dashboard (docs/06 §4.1 「予想勝率」): from the TSI difference
 * along the target curve of docs/03 §14.2 (the middle of each range), plus the home edge.
 * A display aid only; the match itself never reads it.
 * @see docs/06_ui_ux.md §4.1, docs/03_football_engine.md §14.2
 */
import { STRENGTH_TARGETS } from '@etoile/engine';

/**
 * Home edge in win % points (judgement, T3-04: the home win rate of the generated league is about
 * 54%, docs/03 §14.1).
 */
export const HOME_EDGE_PCT = 4;

/** Win % (1–99, rounded) of a club `diff` TSI points stronger than its opponent. */
export function expectedWinPct(diff: number, venue: 'HOME' | 'AWAY' | 'NEUTRAL'): number {
  const pts = STRENGTH_TARGETS.map((t) => [t.diff, (t.min + t.max) / 2] as const);
  const d = Math.abs(diff);
  let pct = pts[pts.length - 1]![1];
  for (let i = 1; i < pts.length; i++) {
    const [d0, p0] = pts[i - 1]!;
    const [d1, p1] = pts[i]!;
    if (d <= d1) {
      pct = p0 + ((p1 - p0) * (d - d0)) / (d1 - d0);
      break;
    }
  }
  // Rounded before mirroring, so a club and its opponent add up to 100.
  pct = Math.round(pct);
  if (diff < 0) pct = 100 - pct;
  pct += venue === 'HOME' ? HOME_EDGE_PCT : venue === 'AWAY' ? -HOME_EDGE_PCT : 0;
  return Math.min(99, Math.max(1, pct));
}
