/**
 * Inputs and outputs of a match (minimal versions; later tasks add fields).
 * @see docs/03_football_engine.md §1.1, §13.1
 */
import type {
  AbilityDef,
  BalanceConfig,
  Commentary,
  ContentPack,
  EpTable,
  RuleSet,
} from '@etoile/content';
import type { AbilityTrigger, ModifierProvider } from '../abilities/index.ts';
import type { PassAnalysis } from '../resolve/pass/pass.ts';
import type { RunAnalysis } from '../resolve/run/run.ts';
import type { KickAnalysis } from '../resolve/kick/kick.ts';
import type { FoulKind } from '../resolve/penalty/penalty.ts';
import type { DefensePlan, OffensePlan, PlayerId } from '../team/types.ts';
import type { OffSlot } from '@etoile/content';
import type { BoxScore } from '../analysis/box-score.ts';
import type { GameState, TeamSide, Winner } from '../state/index.ts';
import type { TeamSnapshot } from '../team/types.ts';

/**
 * Everything a match needs. Later: engineVersion check, game plans, coaches (T1-17 onward).
 * @see docs/03 §1.1
 */
export interface MatchSetup {
  /** 64-bit match seed (docs/03 §1.3). Streams: 'sim' for the match, 'commentary' for wording. */
  /**
   * The engine version the setup expects (docs/03 §1.1). When given, it must equal
   * ENGINE_VERSION, or the match refuses to start (the result would not reproduce).
   */
  readonly engineVersion?: string;
  readonly seed: bigint;
  readonly rules: RuleSet;
  readonly balance: BalanceConfig;
  readonly commentary: Commentary;
  /** Formations, plays, calls, fronts, roles, routes, run concepts (content/, checked). */
  readonly content: ContentPack;
  readonly home: TeamSnapshot;
  readonly away: TeamSnapshot;
  readonly options: {
    readonly playoff: boolean;
    readonly neutralSite?: boolean;
    /** Settings: penalty frequency multiplier (docs/03 §15; default 1). */
    readonly penaltyRate?: number;
    /** Settings: injury frequency multiplier (docs/03 §12.3; default 1, 0 = none). */
    readonly injuryRate?: number;
  };
  /** Special abilities (T2-04 reads them from content/abilities). Default: none. @see docs/03 §5.4 */
  readonly abilities?: ModifierProvider;
  /**
   * Ability definitions (content/abilities, T2-04): without `abilities`, the match runs them for
   * the abilities its players hold (createAbilityProvider). @see docs/04 §7.3
   */
  readonly abilityDefs?: readonly AbilityDef[];
  /**
   * The measured expected points table (content/ep_table.json, T1-25) for the coaches' decisions
   * (penalties, 4th down, the worth of a play). Default: the approximation of `balance.ep`.
   * @see docs/03 §11.6
   */
  readonly epTable?: EpTable;
}

/** A foul on a play (docs/03 §9). */
export interface PenaltyRecord {
  readonly kind: FoulKind;
  readonly by: 'OFFENSE' | 'DEFENSE';
  /** Null for a team foul (delay of game). */
  readonly playerId: PlayerId | null;
  readonly accepted: boolean;
}

/** The pre-snap reads of a run or pass (docs/03 §5.5, T1-16). */
export interface PreSnapRecord {
  readonly disguised: boolean;
  /** The quarterback read the coverage right. */
  readonly readCorrect: boolean;
  /** Against a blitz: read or not. */
  readonly blitzRead?: boolean;
  readonly hotRoute?: OffSlot;
  /** The play called and the play checked to. */
  readonly audible?: { readonly from: string; readonly to: string };
}

/** An injury in a match (docs/03 §12.3). */
export interface InjuryRecord {
  readonly playNo: number;
  readonly playerId: PlayerId;
  /** Weeks out: 0 = the rest of this game; 99 = the season. */
  readonly weeks: number;
}

/** What was called. */
export type PlayKind =
  | 'KICKOFF'
  | 'ONSIDE_KICK'
  | 'FREE_KICK'
  | 'RUN'
  | 'PASS'
  | 'PUNT'
  | 'FIELD_GOAL'
  | 'PAT_KICK'
  | 'TWO_POINT'
  | 'KNEEL'
  | 'SPIKE';

/** What happened (also the commentary template key). */
export type ResultType =
  | 'KICK_TOUCHBACK'
  | 'KICK_SHORT'
  | 'KICK_RETURN'
  | 'ONSIDE_RECOVERED'
  | 'ONSIDE_FAILED'
  | 'RUN'
  | 'RUN_LOSS'
  | 'COMPLETE'
  | 'INCOMPLETE'
  | 'SACK'
  | 'INTERCEPTION'
  | 'FUMBLE'
  | 'PUNT'
  | 'PUNT_TOUCHBACK'
  | 'PUNT_MUFF'
  | 'PUNT_BLOCKED'
  | 'FG_GOOD'
  | 'FG_MISS'
  | 'PAT_GOOD'
  | 'PAT_MISS'
  | 'TWO_POINT_GOOD'
  | 'TWO_POINT_MISS'
  | 'KNEEL'
  | 'SPIKE'
  | 'PENALTY_OFFENSE'
  | 'PENALTY_DEFENSE'
  | 'PENALTY_OFFSETTING';

export type ScoreType =
  'TOUCHDOWN' | 'FIELD_GOAL' | 'SAFETY' | 'PAT' | 'TWO_POINT' | 'DEFENSIVE_TWO_POINT';

/**
 * One play for display and statistics (minimal). Positions in whole yards.
 * Later: offCall/defCall (T1-17/18), players (T1-06+), keyFactors/probabilities (T1-04),
 * ability effect texts (T1-21 / Phase 2), epa (T1-25). @see docs/03 §13.1
 */
export interface PlayRecord {
  readonly no: number;
  readonly period: number;
  /** Clock at the snap. */
  readonly clock: number;
  /** The team with the ball (the kicking team on kicks). */
  readonly offense: TeamSide;
  readonly down: number;
  readonly distance: number;
  readonly ballOn: number;
  /** Everyone on the field for a run or pass (T1-20). */
  readonly participants?: readonly PlayerId[];
  /** The offense's drive number (T1-21). */
  readonly drive: number;
  /** Runs and passes: the call (`play` = called, `audibled` = what it changed to). T1-21. */
  readonly offCall?: {
    readonly formation: string;
    readonly play: string;
    readonly audibled?: string;
  };
  readonly defCall?: {
    readonly front: string;
    readonly coverage: string;
    readonly blitz?: string;
    /** The coverage shown when disguised. */
    readonly disguisedAs?: string;
  };
  /** Who did what (T1-21). */
  readonly players: PlayPlayers;
  /** The biggest contributions to the play's checks (at most 5, by size). T1-21. */
  readonly keyFactors: readonly { readonly key: string; readonly logit: number }[];
  /** The last value of every check made on the play (check name → probability). T1-21. */
  readonly probabilities: Readonly<Record<string, number>>;
  readonly kind: PlayKind;
  readonly result: {
    readonly type: ResultType;
    /** Gain for the offense (or kick return end spot for kickoffs), whole yards. */
    readonly yards: number;
    readonly firstDown: boolean;
    readonly score?: ScoreType;
    readonly scoringTeam?: TeamSide;
    readonly points?: number;
    readonly turnover?: 'INTERCEPTION' | 'FUMBLE' | 'DOWNS';
    /** The quarterback was hit while throwing (not a sack). */
    readonly qbHit?: boolean;
    /** Pass analysis: separation at the catch, pressure, interception source (T1-10c, docs/03 §13.4). */
    readonly pass?: PassAnalysis;
    /** Run analysis: numbers, lane, yards to contact, broken tackles, fumble (T1-13). */
    readonly run?: RunAnalysis;
    /** Kick analysis: punt gross/net, kickoff start, returns, blocks, kick distance (T1-14). */
    readonly kick?: KickAnalysis;
    /** Fouls on the play, accepted or declined (T1-15). */
    readonly penalties?: readonly PenaltyRecord[];
    /** Pre-snap reads of runs and passes (T1-16). */
    readonly presnap?: PreSnapRecord;
    /** Players hurt on the play, with weeks out (0 = this game; T1-20). */
    readonly injuries?: readonly { readonly playerId: PlayerId; readonly weeks: number }[];
  };
  /** Score after the play. */
  readonly score: Readonly<Record<TeamSide, number>>;
  /** Abilities that fired for this play (including the break hooks just before it). */
  readonly abilities: readonly AbilityTrigger[];
  /** Play-by-play (ja), from the commentary stream. */
  readonly text: string;
  /** Big play, turnover, score, ability activation or 4th-down try. */
  readonly isKeyPlay: boolean;
}

/** One blitz pickup (docs/03 §6.2.1, T2-10d). */
export interface PickupRecord {
  readonly back: PlayerId;
  readonly rusher: PlayerId;
  readonly held: boolean;
}

/** One run block battle (docs/03 §7.3, T2-14). */
export interface RunBlockRecord {
  readonly blocker: PlayerId;
  readonly defender: PlayerId;
  readonly won: boolean;
}

/** The players of a play (docs/03 §13.1). */
export interface PlayPlayers {
  readonly passer?: PlayerId;
  readonly target?: PlayerId;
  readonly carrier?: PlayerId;
  /** Who made the tackle (and assists); sacks list the sacker. */
  readonly tacklers: readonly PlayerId[];
  readonly pressurer?: PlayerId;
  /** The blocker(s) the pressurer beat; missing for a free rusher (T2-10b, ability A/B). */
  readonly beaten?: readonly PlayerId[];
  /** Blitz pickups: the back who stayed in, the rusher, and whether she held (T2-10d). */
  readonly pickups?: readonly PickupRecord[];
  /** Run blocks: the rated blocker, the defender, and whether the block won (T2-14). */
  readonly runBlocks?: readonly RunBlockRecord[];
  /** Every tackle attempt on the ball carrier, in order (runs and after the catch; T2-14). */
  readonly contacts?: readonly PlayerId[];
  /** The defender on the target (coverage). */
  readonly defender?: PlayerId;
  readonly interceptor?: PlayerId;
  /** Forced a fumble (the tackler at the fumble). */
  readonly forcedFumble?: PlayerId;
  readonly kicker?: PlayerId;
  readonly returner?: PlayerId;
}

/** Team totals (minimal). Later: full team and player statistics (T1-21, docs/03 §13.4). */
export interface TeamBox {
  /** Runs, passes, sacks, kneels and spikes. */
  plays: number;
  firstDowns: number;
  passAttempts: number;
  completions: number;
  passYards: number;
  sacked: number;
  interceptionsThrown: number;
  rushes: number;
  rushYards: number;
  fumblesLost: number;
  punts: number;
  fieldGoalAttempts: number;
  fieldGoalsMade: number;
  penalties: number;
  /** Times the quarterback was hit while throwing (sacks not included). */
  qbHitsTaken: number;
}

/**
 * The finished match (minimal). Later: drives, player box score, injuries, fatigue, chemistry.
 * @see docs/03 §1.1
 */
export interface MatchResult {
  readonly finalScore: { readonly home: number; readonly away: number };
  readonly winner: Winner;
  readonly overtime: boolean;
  readonly plays: readonly PlayRecord[];
  readonly box: Readonly<Record<TeamSide, TeamBox>>;
  /** Every ability that fired, with the play it belongs to. */
  readonly abilityTriggers: readonly (AbilityTrigger & { readonly playNo: number })[];
  /** Hash of the play facts (text excluded), for reproducibility checks. */
  readonly checksum: string;
  /** The engine version that produced this result (T1-22). */
  readonly engineVersion: string;
  /** Energy of every player at the end (docs/03 §12.1, T1-20). */
  readonly endEnergy: Readonly<Record<PlayerId, number>>;
  /** Injuries in the match (T1-20). */
  readonly injuries: readonly InjuryRecord[];
  /** Plan changes made at halftime, in order (absent when none; T3-09a). */
  readonly halftimeAdjustments?: readonly (PlanAdjustment & { readonly side: TeamSide })[];
  /** Individual and team statistics from the plays (docs/03 §13.4, T1-21). */
  readonly stats: BoxScore;
}

/** A plan change at halftime (docs/06 §5.5, ADR-005; T3-09a). */
export interface PlanAdjustment {
  readonly plan?: OffensePlan;
  readonly defensePlan?: DefensePlan;
}

export interface MatchSim {
  /** Plays one snap or kick; null once the game is over. */
  step(): PlayRecord | null;
  /**
   * Plays to the end of the first half and stops there (the state is then the start of the 3rd
   * quarter). Going on with `step()` plays exactly what an uninterrupted match would.
   */
  playFirstHalf(): PlayRecord[];
  /** Stopped at halftime by `playFirstHalf`, no second-half play yet. */
  atHalftime(): boolean;
  /** Changes a team's plan for the second half; only at halftime (D-04: no other intervention). */
  adjustPlan(side: TeamSide, change: PlanAdjustment): void;
  state(): GameState;
  result(): MatchResult;
}
