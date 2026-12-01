/**
 * The situation classification of the coach AI: down and distance, field zone, time and score.
 * @see docs/03_football_engine.md §11.1
 */
import { TENTHS, opp, type GameState } from '../state/game-state.ts';
import { downDistance, type DownDistance } from './down-distance.ts';

export type FieldZone = 'BACKED_UP' | 'OWN' | 'MID' | 'FRINGE' | 'RED' | 'GOAL';
export type TimeSituation = 'NORMAL' | 'TWO_MIN' | 'FOUR_MIN' | 'DESPERATION';

export interface Situation {
  readonly downDist: DownDistance;
  readonly field: FieldZone;
  readonly time: TimeSituation;
}

/** Field zone by the ball's yard line from the offense's own goal (whole yards, 1–99). @see §11.1 */
export function fieldZone(ballOn: number): FieldZone {
  if (ballOn <= 10) return 'BACKED_UP';
  if (ballOn <= 40) return 'OWN';
  if (ballOn <= 60) return 'MID';
  if (ballOn <= 79) return 'FRINGE';
  if (ballOn <= 94) return 'RED';
  return 'GOAL';
}

/**
 * Time and score for the team with the ball (§11.1): DESPERATION — 4th quarter, 3:00 or less,
 * behind by two scores or more (9+); FOUR_MIN — 4th quarter, 5:00 or less, ahead; TWO_MIN — the
 * last 2:00 of either half, behind or tied; otherwise NORMAL. Overtime counts as the 4th quarter.
 */
export function timeSituation(gs: GameState): TimeSituation {
  const margin = gs.score[gs.possession] - gs.score[opp(gs.possession)];
  const late = gs.period >= 4;
  if (late && gs.clock <= 180 && margin <= -9) return 'DESPERATION';
  if (late && gs.clock <= 300 && margin > 0) return 'FOUR_MIN';
  if ((gs.period === 2 || late) && gs.clock <= 120 && margin <= 0) return 'TWO_MIN';
  return 'NORMAL';
}

/** The situation for the team with the ball. @see §11.1 */
export function classifySituation(gs: GameState): Situation {
  return {
    downDist: downDistance(gs.down, Math.ceil(gs.distance10 / TENTHS)),
    field: fieldZone(Math.round(gs.ballOn10 / TENTHS)),
    time: timeSituation(gs),
  };
}
