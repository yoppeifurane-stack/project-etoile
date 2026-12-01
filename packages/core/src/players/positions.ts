/**
 * Position proficiency (docs/04 §5): the starting proficiency from the natural position, and the
 * weekly conversion drill. The penalty in a match is the engine's (eff, `positionFitPenalty`).
 * @see docs/04_players_abilities.md §5.2–5.3
 */
import { POSITIONS, type Position, type Positions } from '@etoile/content';
import type { Rng } from '@etoile/engine';

/**
 * Proficiency 0–100 at every position for a player whose natural position is `natural`: the
 * table of §5.2; a blank cell draws from `blank` (its middle without a generator); a QB elsewhere
 * is `qbToOthers`, anybody else at QB `qbFromOthers`. @see docs/04 §5.2
 */
export function initialProficiency(
  natural: Position,
  positions: Positions,
  rng?: Rng,
): Record<Position, number> {
  const row = positions.proficiency[natural] ?? {};
  const out = {} as Record<Position, number>;
  for (const pos of POSITIONS) {
    if (pos === natural) out[pos] = 100;
    else if (natural === 'QB') out[pos] = positions.qbToOthers;
    else if (pos === 'QB') out[pos] = positions.qbFromOthers;
    else
      out[pos] =
        row[pos] ??
        (rng
          ? rng.int(positions.blank.min, positions.blank.max)
          : Math.floor((positions.blank.min + positions.blank.max) / 2));
  }
  return out;
}

/**
 * One week of the conversion drill: + weekly + bonus (the coach's development and the player's
 * personality, within ±bonusMax), up to the starting proficiency + capAboveInitial and 100.
 * @see docs/04 §5.3
 */
export function convertStep(
  current: number,
  initial: number,
  positions: Positions,
  bonus = 0,
): number {
  const C = positions.convert;
  const step = C.weekly + Math.max(-C.bonusMax, Math.min(C.bonusMax, bonus));
  const cap = Math.min(100, initial + C.capAboveInitial);
  return Math.max(current, Math.min(cap, current + step));
}
