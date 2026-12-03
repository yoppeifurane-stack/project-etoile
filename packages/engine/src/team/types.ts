/**
 * Players and teams as the engine sees them (minimal snapshots).
 * @see docs/03_football_engine.md §1.1, §3.2–3.5; docs/04_players_abilities.md §5
 */
import type { DefSlot, OffSlot } from '@etoile/content';
import type { Attrs } from './attrs.ts';

/** Engine-side player id (the save's integer ids are mapped by core / persistence). */
export type PlayerId = string;

/**
 * Player positions. Linebackers are split into OLB and ILB to match the position-fit table
 * (docs/04 §5.2). @see docs/03 §3.2
 */
export type Position =
  | 'QB' | 'RB' | 'FB' | 'WR' | 'TE' | 'OT' | 'OG' | 'C'
  | 'DE' | 'DT' | 'OLB' | 'ILB' | 'CB' | 'S' | 'K' | 'P'; // prettier-ignore

/** Five-step form, changed week to week outside the match (docs/02 §6.4). */
export type Condition = 'GREAT' | 'GOOD' | 'NORMAL' | 'POOR' | 'AWFUL';

/** Special-teams slots (docs/08 §8 depth_charts). */
export type SpecialSlot = 'K' | 'P' | 'KR' | 'PR';

export type Slot = OffSlot | DefSlot | SpecialSlot;

/**
 * The position a slot is played as, for position fit. Returners have none (any player may
 * return kicks without a fit penalty). Exhaustive over `Slot`.
 * @see docs/04 §5.1
 */
export const SLOT_POSITION: Readonly<Record<Slot, Position | null>> = {
  QB: 'QB', RB: 'RB', FB: 'FB',
  X: 'WR', Z: 'WR', SL: 'WR', SR: 'WR', S3: 'WR',
  Y: 'TE', Y2: 'TE', Y3: 'TE',
  LT: 'OT', RT: 'OT', LG: 'OG', RG: 'OG', C: 'C',
  DE_L: 'DE', DE_R: 'DE', DT_L: 'DT', DT_R: 'DT', NT: 'DT', DL_L: 'DT', DL_R: 'DT',
  OLB_L: 'OLB', OLB_R: 'OLB', ILB_L: 'ILB', ILB_R: 'ILB', MLB: 'ILB',
  CB1: 'CB', CB2: 'CB', CB3: 'CB', CB4: 'CB', FS: 'S', SS: 'S',
  K: 'K', P: 'P', KR: null, PR: null,
}; // prettier-ignore

/**
 * A player at kickoff (minimal). Later: chemistry partners, scheme familiarity, injuries.
 * @see docs/03 §1.1
 */
export interface PlayerSnapshot {
  readonly id: PlayerId;
  /** Display name (roster generation, T1-26 / T2-11). Commentary falls back to the id. */
  readonly name?: string;
  readonly position: Position;
  /** Internal ratings 1–99. */
  readonly attrs: Attrs;
  readonly condition: Condition;
  /** Proficiency 0–100 by position (100 = own position); missing = 0. @see docs/04 §5.1 */
  readonly fit: Readonly<Partial<Record<Position, number>>>;
  /** Special ability ids (filled in Phase 2). */
  readonly abilities: readonly string[];
}

/** Coaching staff ratings 0–100 (default 50). @see docs/03 §11.7, docs/08 coaches */
export interface CoachRatings {
  readonly offPlaycalling: number;
  readonly defPlaycalling: number;
  readonly adaptability: number;
  readonly gameManagement: number;
  readonly discipline: number;
}

/** The offensive part of the game plan (docs/02 §9.4). T1-17. */
export interface OffensePlan {
  /** Pass share of the run/pass slider, 30–70 (50 = balanced). */
  readonly passRatio: number;
  readonly deepShots: 'LOW' | 'STANDARD' | 'HIGH';
  readonly aggression: 'CAUTIOUS' | 'STANDARD' | 'AGGRESSIVE';
  /** Up to two featured players (plays reading them first get a bonus). */
  readonly featured: readonly PlayerId[];
  /** QB discretion: LOW = no audibles, HIGH = audibles one man earlier against a loaded box. */
  readonly qbDiscretion: 'LOW' | 'STANDARD' | 'HIGH';
  /** Tempo outside the two- and four-minute situations (T1-19). */
  readonly tempo: 'SLOW' | 'NORMAL' | 'HURRY';
}

/** The defensive part of the game plan (docs/02 §9.4). T1-18. */
export interface DefensePlan {
  /** Base blitz rate (low 0.10 / standard 0.22 / high 0.35 / all-out 0.50). */
  readonly blitzRate: number;
  readonly coverageLean: 'MAN' | 'BALANCED' | 'ZONE';
  readonly shellLean: 'SINGLE_HIGH' | 'BALANCED' | 'TWO_HIGH';
  /** The front against 21 / 12 personnel. */
  readonly baseFront: 'BASE_43' | 'BASE_34';
  /**
   * CB shadow: the opponent's receiver CB1 follows wherever he lines up, in man coverage
   * (docs/02 §9.4; T3-08a). Absent = off.
   */
  readonly cbShadow?: PlayerId;
  /** QB spy: the own defender who spies the quarterback in man coverage (T3-08a). Absent = off. */
  readonly qbSpy?: PlayerId;
}

export const DEFAULT_DEFENSE_PLAN: DefensePlan = {
  blitzRate: 0.22,
  coverageLean: 'BALANCED',
  shellLean: 'BALANCED',
  baseFront: 'BASE_43',
};

export const DEFAULT_COACH: CoachRatings = {
  offPlaycalling: 50,
  defPlaycalling: 50,
  adaptability: 50,
  gameManagement: 50,
  discipline: 50,
};

export const DEFAULT_OFFENSE_PLAN: OffensePlan = {
  passRatio: 50,
  deepShots: 'STANDARD',
  aggression: 'STANDARD',
  featured: [],
  qbDiscretion: 'STANDARD',
  tempo: 'NORMAL',
};

/**
 * A team at kickoff: players, the depth chart (starter first, then backups), and (T1-17) the
 * coaches and the offensive game plan (defaults when missing). Chemistry later. @see docs/03 §1.1
 */
export interface TeamSnapshot {
  readonly id: string;
  readonly players: readonly PlayerSnapshot[];
  readonly depth: Readonly<Partial<Record<Slot, readonly PlayerId[]>>>;
  readonly coach?: CoachRatings;
  readonly plan?: OffensePlan;
  /** The defensive game plan (T1-18; default when missing). */
  readonly defensePlan?: DefensePlan;
  /** Rotation policy by unit (T1-20, docs/03 §11.8; default STANDARD). */
  readonly rotation?: {
    readonly offense: 'STARS' | 'STANDARD' | 'ROTATE';
    readonly defense: 'STARS' | 'STANDARD' | 'ROTATE';
  };
  /** Pair chemistry 0–100 by pairKey (docs/04 §11, T2-09); none = 0 for every pair. */
  readonly chemistry?: Readonly<Record<string, number>>;
  /** The GM's playbook (docs/06 §4.5, T3-07); none = every content play at its base weight. */
  readonly playbook?: Playbook;
  /** The club's injury rate × (its medical centre, docs/02 §8.5, T4-10); default 1. */
  readonly injuryRate?: number;
}

/** A play's place in the playbook: on or off, and its weight 1–5 (replaces `baseWeight`). */
export interface PlaybookEntry {
  readonly enabled: boolean;
  readonly weight: number;
}

/** Offensive plays and defensive calls by id; one that is not listed keeps its content weight. */
export interface Playbook {
  readonly offense?: Readonly<Record<string, PlaybookEntry>>;
  readonly defense?: Readonly<Record<string, PlaybookEntry>>;
}
