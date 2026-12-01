/**
 * Simplified expected points for decisions (accepting penalties now; 4th downs and two-point
 * tries in T1-19). Replaced by the measured table of `tools/ep-table` later.
 * @see docs/03_football_engine.md §11.6
 */
import type { BalanceConfig } from '@etoile/content';
import { TENTHS, opp, type GameState, type TeamSide } from '../state/game-state.ts';

/** EP ≈ base + ballOnK × ballOn − downK × (down − 1) − distanceK × (distance − 10). @see §11.6 */
export function expectedPoints(
  ballOn: number,
  down: number,
  distance: number,
  balance: BalanceConfig,
): number {
  const E = balance.ep;
  return E.base + E.ballOnK * ballOn - E.downK * (down - 1) - E.distanceK * (distance - 10);
}

/**
 * The worth of a state to `team`: the score margin plus the expected points of what comes next
 * (the team with the ball: +EP, the other: −EP; a PAT to try: +patValue; kicking off: minus the
 * receiving team's EP at `ep.kickoffStart`). @see §9.3, §11.6
 */
export function stateValue(gs: GameState, team: TeamSide, balance: BalanceConfig): number {
  const margin = gs.score[team] - gs.score[opp(team)];
  const sign = gs.possession === team ? 1 : -1;
  switch (gs.phase) {
    case 'SCRIMMAGE':
      return (
        margin +
        sign * expectedPoints(gs.ballOn10 / TENTHS, gs.down, gs.distance10 / TENTHS, balance)
      );
    case 'PAT':
      return margin + sign * balance.ep.patValue;
    case 'KICKOFF':
    case 'FREE_KICK':
      return margin - sign * expectedPoints(balance.ep.kickoffStart, 1, 10, balance);
    case 'END':
      return margin;
  }
}
