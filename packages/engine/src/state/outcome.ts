/**
 * What a play produced, after penalty acceptance (docs/03 §5.1 step 6). The resolvers for
 * passes, runs and kicks (T1-06 onward) fill these; advanceState turns them into the next state.
 * All distances are tenths of a yard. "Offense frame" = measured from the possessing team's own
 * goal line, as `GameState.ballOn10`.
 * `seconds` is the whole seconds from the snap to the whistle (§10.1; default 0, e.g. touchbacks
 * and pre-snap fouls). The try after a touchdown is untimed whatever it says.
 * @see docs/03_football_engine.md §5.6, §10
 */

interface Timed {
  readonly seconds?: number;
}

/** Run, completed or incomplete pass (0), sack, kneel, spike. */
export interface ScrimmageOutcome extends Timed {
  readonly type: 'SCRIMMAGE';
  /** Net gain from the line of scrimmage (negative for a loss). */
  readonly yards10: number;
  /** Incomplete pass or spike: stops the clock. */
  readonly incomplete?: boolean;
  /** Ended out of bounds: stops the clock late in a half, otherwise restarts on the ready signal. */
  readonly outOfBounds?: boolean;
}

/** Interception or lost fumble. */
export interface TurnoverOutcome extends Timed {
  readonly type: 'TURNOVER';
  readonly kind: 'INTERCEPTION' | 'FUMBLE';
  /** Where the defense gained possession, offense frame (may be beyond 0–1000, in an end zone). */
  readonly at10: number;
  /** Yards the defense returned, towards the offense's goal line. */
  readonly return10: number;
}

export type PuntOutcome = Timed &
  (
    | { readonly type: 'PUNT'; readonly result: 'TOUCHBACK' }
    /** Where the receiving team is down (fair catch, downed, return), kicking team's frame. */
    | { readonly type: 'PUNT'; readonly result: 'RETURN'; readonly end10: number }
    /** Muff recovered by the kicking team, kicking team's frame. */
    | { readonly type: 'PUNT'; readonly result: 'KICKING_RECOVERS'; readonly end10: number }
  );

export interface FieldGoalOutcome extends Timed {
  readonly type: 'FIELD_GOAL';
  readonly good: boolean;
}

export interface PatOutcome extends Timed {
  readonly type: 'PAT';
  readonly attempt: 'KICK' | 'TWO_POINT';
  readonly good: boolean;
  /** The defense took the ball back to the other end zone (2 points for the defense). */
  readonly defenseReturn?: boolean;
}

/** Kickoff or free kick after a safety. */
export type KickoffOutcome = Timed &
  (
    | { readonly type: 'KICKOFF'; readonly result: 'TOUCHBACK' }
    /** Landed short of the landing zone. */
    | { readonly type: 'KICKOFF'; readonly result: 'SHORT' }
    /** Where the return ends, receiving team's frame. */
    | { readonly type: 'KICKOFF'; readonly result: 'RETURN'; readonly end10: number }
    /** Onside kick recovered by the kicking team, kicking team's frame. */
    | { readonly type: 'KICKOFF'; readonly result: 'ONSIDE_RECOVERED'; readonly end10: number }
  );

/**
 * An accepted penalty that replaces the play. Enforced from the previous spot (docs/03 §2.2),
 * except spot fouls (`spot10`, offense frame: defensive pass interference).
 */
export interface PenaltyOutcome extends Timed {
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
