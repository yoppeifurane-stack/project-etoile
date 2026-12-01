/**
 * The state of a match between plays.
 * Positions and distances are integers in tenths of a yard (`ballOn10` 0–1000 = own goal line
 * to the opponent's goal line). Records round to whole yards.
 * @see docs/03_football_engine.md §3.1, §4.1
 */
import type { RuleSet } from '@etoile/content';

export type TeamSide = 'HOME' | 'AWAY';

/** The other team. */
export const opp = (side: TeamSide): TeamSide => (side === 'HOME' ? 'AWAY' : 'HOME');

/**
 * KICKOFF / FREE_KICK: `possession` is the kicking team and `ballOn10` the kick spot.
 * PAT: `possession` is the team that scored the touchdown.
 */
export type Phase = 'KICKOFF' | 'SCRIMMAGE' | 'PAT' | 'FREE_KICK' | 'END';
export type Down = 1 | 2 | 3 | 4;

/**
 * The clock until the next snap. STOPPED: starts at the snap. RUNNING: runs the tempo time.
 * RESTART_ON_READY: early out of bounds, runs the tempo time minus the ready discount.
 * @see docs/03 §2.1, §10.2
 */
export type ClockStatus = 'STOPPED' | 'RUNNING' | 'RESTART_ON_READY';

/** Overtime bookkeeping. @see docs/03 §5.6 row 14 */
export interface OvertimeState {
  /** The team that won the toss and received first. */
  readonly firstPossession: TeamSide;
  /** Finished possessions per team (a possession ends with a score, a change of possession or a safety). */
  readonly possessionsDone: Readonly<Record<TeamSide, number>>;
  /** Both teams have had the ball and the score was tied: the next score wins. */
  readonly suddenDeath: boolean;
}

/** Who won (TIE: regular-season overtime ended tied). */
export type Winner = TeamSide | 'TIE';

/** Tenths of a yard per yard. */
export const TENTHS = 10;
/** The opponent's goal line in tenths. */
export const GOAL10 = 100 * TENTHS;
/** A normal first-down distance (10 yd) in tenths. */
export const FIRST_DOWN10 = 10 * TENTHS;

/**
 * @see docs/03 §3.1. Added by later tasks: `fatigue` (T1-20), `memory` (T1-18).
 */
export interface GameState {
  /** 1–4 regulation, 5+ overtime. */
  readonly period: number;
  /** Whole seconds left in the period. advanceState leaves it alone; beforeSnap / afterPlay run it. */
  readonly clock: number;
  readonly clockStatus: ClockStatus;
  readonly possession: TeamSide;
  /** Ball position from the possessing team's own goal line, tenths of a yard (0–1000). */
  readonly ballOn10: number;
  readonly down: Down;
  /** Tenths of a yard to the line to gain (to the goal line when goal to go). */
  readonly distance10: number;
  readonly score: Readonly<Record<TeamSide, number>>;
  readonly timeouts: Readonly<Record<TeamSide, number>>;
  readonly phase: Phase;
  readonly twoMinuteWarningDone: Readonly<{ 2: boolean; 4: boolean }>;
  /** The team that kicked the opening kickoff (the other team kicks off the second half). */
  readonly openingKicker: TeamSide;
  /** One untimed down is owed (defensive foul on a play that ran out the period). */
  readonly untimedDown: boolean;
  readonly otState?: OvertimeState;
  /** Set when `phase` is END. */
  readonly result?: Winner;
  /** Possession series number (increments when a new series starts after a change of possession). */
  readonly driveNo: number;
  readonly playNo: number;
}

/**
 * The state before the opening kickoff.
 * @see docs/03 §2.1, §3.1
 */
export function initialState(rules: RuleSet, kickingTeam: TeamSide): GameState {
  return {
    period: 1,
    clock: rules.game.periodSeconds,
    clockStatus: 'STOPPED',
    possession: kickingTeam,
    ballOn10: rules.kickoff.spot * TENTHS,
    down: 1,
    distance10: FIRST_DOWN10,
    score: { HOME: 0, AWAY: 0 },
    timeouts: { HOME: rules.timeouts.perHalf, AWAY: rules.timeouts.perHalf },
    phase: 'KICKOFF',
    twoMinuteWarningDone: { 2: false, 4: false },
    openingKicker: kickingTeam,
    untimedDown: false,
    driveNo: 0,
    playNo: 0,
  };
}
