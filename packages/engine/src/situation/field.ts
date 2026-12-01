/**
 * The compressed field near the goal line (T1-14b): the end line limits how deep a ball can be
 * thrown, and the shorter the room from the line of scrimmage to the end line, the less space a
 * receiver has to get open and the more crowded the run lanes are.
 * @see docs/03_football_engine.md §6.12
 */
import type { BalanceConfig } from '@etoile/content';
import { GOAL10, TENTHS } from '../state/game-state.ts';

/** Depth of the end zone in yards (NFL). */
const END_ZONE = 10;

/** Yards from the line of scrimmage to the end line. */
function room(ballOn10: number): number {
  return (GOAL10 - ballOn10) / TENTHS + END_ZONE;
}

/**
 * 0 in the open field, 1 − room / goalLine.roomFull once the room to the end line is shorter
 * than roomFull (at the 1-yard line with roomFull 30: 1 − 11/30). @see docs/03 §6.12
 */
export function fieldCompression(ballOn10: number, balance: BalanceConfig): number {
  return Math.max(0, 1 - room(ballOn10) / balance.goalLine.roomFull);
}

/** The longest throw that still lands inside the end line (yards). @see docs/03 §6.12 */
export function endLineAir(ballOn10: number, balance: BalanceConfig): number {
  return room(ballOn10) - balance.goalLine.endLineMargin;
}
