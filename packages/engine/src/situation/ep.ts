/**
 * Expected points for decisions (accepting penalties, 4th downs) and the worth of a state.
 * With the measured table of `pnpm ep-table` (content/ep_table.json, T1-25) when given; the
 * approximation of `balance.ep` otherwise.
 * @see docs/03_football_engine.md §11.6
 */
import type { BalanceConfig, EpTable } from '@etoile/content';
import { clamp } from '../rng/dmath.ts';
import { TENTHS, opp, type GameState, type TeamSide } from '../state/game-state.ts';

/** The table cell value, interpolated between ball-on bucket centers. @see §11.6 */
function fromTable(t: EpTable, ballOn: number, down: number, distance: number): number {
  const rows = t.ep[clamp(down, 1, 4) - 1]!;
  const found = t.distanceBuckets.findIndex((b) => distance <= b);
  const col = found < 0 ? t.distanceBuckets.length - 1 : found;
  const pos = ballOn / t.ballOnStep - 0.5;
  const i0 = clamp(Math.floor(pos), 0, rows.length - 1);
  const i1 = Math.min(i0 + 1, rows.length - 1);
  const w = clamp(pos - i0, 0, 1);
  return rows[i0]![col]! * (1 - w) + rows[i1]![col]! * w;
}

/**
 * EP of the team with the ball: the measured table when given, else
 * base + ballOnK × ballOn − downK × (down − 1) − distanceK × (distance − 10). @see §11.6
 */
export function expectedPoints(
  ballOn: number,
  down: number,
  distance: number,
  balance: BalanceConfig,
  table?: EpTable,
): number {
  if (table) return fromTable(table, ballOn, down, distance);
  const E = balance.ep;
  return E.base + E.ballOnK * ballOn - E.downK * (down - 1) - E.distanceK * (distance - 10);
}

/**
 * The worth of a state to `team`: the score margin plus the expected points of what comes next
 * (the team with the ball: +EP, the other: −EP; a try to make: + its average points; kicking off:
 * minus the receiving team's EP). @see §9.3, §11.6
 */
export function stateValue(
  gs: GameState,
  team: TeamSide,
  balance: BalanceConfig,
  table?: EpTable,
): number {
  const margin = gs.score[team] - gs.score[opp(team)];
  const sign = gs.possession === team ? 1 : -1;
  switch (gs.phase) {
    case 'SCRIMMAGE':
      return (
        margin +
        sign * expectedPoints(gs.ballOn10 / TENTHS, gs.down, gs.distance10 / TENTHS, balance, table)
      );
    case 'PAT':
      return margin + sign * (table?.pat ?? balance.ep.patValue);
    case 'KICKOFF':
    case 'FREE_KICK':
      return (
        margin - sign * (table?.kickoff ?? expectedPoints(balance.ep.kickoffStart, 1, 10, balance))
      );
    case 'END':
      return margin;
  }
}
