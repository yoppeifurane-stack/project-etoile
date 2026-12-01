/**
 * What a play produced, after penalty acceptance (docs/03 §5.1 step 6). The resolvers for
 * passes, runs and kicks (T1-06 onward) fill these; advanceState turns them into the next state.
 * All distances are tenths of a yard. "Offense frame" = measured from the possessing team's own
 * goal line, as `GameState.ballOn10`.
 * @see docs/03_football_engine.md §5.6
 */

/** Run, completed or incomplete pass (0), sack, kneel, spike. */
export interface ScrimmageOutcome {
  readonly type: 'SCRIMMAGE';
  /** Net gain from the line of scrimmage (negative for a loss). */
  readonly yards10: number;
}

/** Interception or lost fumble. */
export interface TurnoverOutcome {
  readonly type: 'TURNOVER';
  readonly kind: 'INTERCEPTION' | 'FUMBLE';
  /** Where the defense gained possession, offense frame (may be beyond 0–1000, in an end zone). */
  readonly at10: number;
  /** Yards the defense returned, towards the offense's goal line. */
  readonly return10: number;
}

export type PuntOutcome =
  | { readonly type: 'PUNT'; readonly result: 'TOUCHBACK' }
  /** Where the receiving team is down (fair catch, downed, return), kicking team's frame. */
  | { readonly type: 'PUNT'; readonly result: 'RETURN'; readonly end10: number }
  /** Muff recovered by the kicking team, kicking team's frame. */
  | { readonly type: 'PUNT'; readonly result: 'KICKING_RECOVERS'; readonly end10: number };

export interface FieldGoalOutcome {
  readonly type: 'FIELD_GOAL';
  readonly good: boolean;
}

export interface PatOutcome {
  readonly type: 'PAT';
  readonly attempt: 'KICK' | 'TWO_POINT';
  readonly good: boolean;
  /** The defense took the ball back to the other end zone (2 points for the defense). */
  readonly defenseReturn?: boolean;
}

/** Kickoff or free kick after a safety. */
export type KickoffOutcome =
  | { readonly type: 'KICKOFF'; readonly result: 'TOUCHBACK' }
  /** Landed short of the landing zone. */
  | { readonly type: 'KICKOFF'; readonly result: 'SHORT' }
  /** Where the return ends, receiving team's frame. */
  | { readonly type: 'KICKOFF'; readonly result: 'RETURN'; readonly end10: number }
  /** Onside kick recovered by the kicking team, kicking team's frame. */
  | { readonly type: 'KICKOFF'; readonly result: 'ONSIDE_RECOVERED'; readonly end10: number };

/**
 * An accepted penalty that replaces the play. Enforced from the previous spot (docs/03 §2.2),
 * except spot fouls (`spot10`, offense frame: defensive pass interference).
 */
export interface PenaltyOutcome {
  readonly type: 'PENALTY';
  readonly by: 'OFFENSE' | 'DEFENSE';
  readonly yards10: number;
  readonly autoFirstDown?: boolean;
  readonly spot10?: number;
}

export type PlayOutcome =
  | ScrimmageOutcome
  | TurnoverOutcome
  | PuntOutcome
  | FieldGoalOutcome
  | PatOutcome
  | KickoffOutcome
  | PenaltyOutcome;
