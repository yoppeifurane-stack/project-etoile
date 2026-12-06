/**
 * Ability hook points, the modifier vocabulary and what a hook tells the abilities about the
 * moment (who takes part, the lineup, energy, facts of the play). The abilities themselves are
 * content/abilities, run by createAbilityProvider (T2-04).
 * @see docs/03_football_engine.md §5.4, docs/04_players_abilities.md §7.3
 */
import type { Rng } from '../rng/index.ts';
import type { GameState } from '../state/index.ts';
import type { AttrCode } from '../team/attrs.ts';
import type { PlayerId, Slot } from '../team/types.ts';

/** Where abilities can step in. @see docs/03 §5.4 */
export const HOOK_IDS = [
  'GAME_START', 'HALF_START', 'DRIVE_START', 'PLAY_START', 'PLAY_CALL', 'PRE_SNAP_READ',
  'PASS_RUSH', 'RELEASE', 'ROUTE_SEP', 'QB_READ', 'PRESSURE', 'THROW', 'CATCH', 'YAC', 'CONTACT',
  'RUN_BLOCK', 'RUN_LANE', 'FUMBLE', 'KICK', 'RETURN', 'PENALTY', 'FATIGUE', 'INJURY',
] as const; // prettier-ignore
export type HookId = (typeof HOOK_IDS)[number];

/** What an ability does when it fires. @see docs/03 §5.4 */
export type Modifier =
  | { readonly op: 'ADD_ATTR'; readonly attr: AttrCode; readonly value: number }
  | { readonly op: 'ADD_LOGIT'; readonly check: string; readonly value: number }
  | { readonly op: 'ADD_SEP'; readonly value: number }
  | { readonly op: 'ADD_TIME'; readonly target: string; readonly seconds: number }
  | { readonly op: 'ADD_YARDS'; readonly target: string; readonly yards: number }
  | { readonly op: 'SET_POLICY'; readonly policy: string }
  | { readonly op: 'REROLL'; readonly check: string; readonly mode: 'ADVANTAGE' | 'DISADVANTAGE' }
  | { readonly op: 'SHIFT_ATTENTION'; readonly target: string; readonly value: number }
  | { readonly op: 'FORCE_ASSIGNMENT'; readonly rule: string }
  | { readonly op: 'GRANT_OPTION'; readonly option: string }
  | { readonly op: 'TRIGGER_EVENT'; readonly event: string };

export type ModifierOp = Modifier['op'];

export const MODIFIER_OPS: readonly ModifierOp[] = [
  'ADD_ATTR', 'ADD_LOGIT', 'ADD_SEP', 'ADD_TIME', 'ADD_YARDS', 'SET_POLICY',
  'REROLL', 'SHIFT_ATTENTION', 'FORCE_ASSIGNMENT', 'GRANT_OPTION', 'TRIGGER_EVENT',
]; // prettier-ignore

/** A modifier from one player's ability, active at one hook. */
export interface ActiveModifier {
  /** Whom the effect applies to. */
  readonly playerId: PlayerId;
  readonly abilityId: string;
  readonly hook: HookId;
  readonly modifier: Modifier;
  /** The ability's holder, when the effect applies to a teammate (`to: TEAM`; T2-17). */
  readonly holder?: PlayerId;
  /** The effect's index in the ability (T2-23: one effect counts once per resolution). */
  readonly effect?: number;
}

/** Facts of the play a condition can ask about (docs/04 §7.3). */
export interface HookFacts {
  readonly routeClass?: 'SHORT' | 'INTER' | 'DEEP' | 'SCREEN';
  /** Each route runner's route class (ROUTE_SEP, where every runner counts; T2-10c). */
  readonly routeClassOf?: Readonly<Record<PlayerId, 'SHORT' | 'INTER' | 'DEEP' | 'SCREEN'>>;
  readonly coverage?: 'MAN' | 'ZONE';
  readonly hurried?: boolean;
  readonly onRun?: boolean;
  /** The receiver the ball goes to. */
  readonly target?: PlayerId;
  /** The last tackler of the contact chain (a run's last level, the last YAC tackler; T2-22). */
  readonly lastTackler?: PlayerId;
}

/**
 * The situation at a hook. `involved`: the players taking part in the check (only their
 * abilities fire); without it, everybody on the field (`lineup`), or every holder when the
 * lineup is not known (the match's GAME_START … PLAY_START hooks). @see docs/04 §7.3
 */
export interface HookContext {
  readonly hook: HookId;
  readonly state: GameState;
  readonly involved?: readonly PlayerId[];
  /** Both teams' players on the field, by slot. */
  readonly lineup?: Readonly<Record<PlayerId, Slot>>;
  /** In-game energy by player (missing = 100). */
  readonly energy?: ReadonlyMap<PlayerId, number>;
  readonly facts?: HookFacts;
}

/**
 * Answers "which modifiers are active at this hook". T2-04 implements it from content/abilities
 * (conditions, proc chance with the given rng, limits). A provider that has nothing to return
 * must not touch the rng, so a match without abilities is unchanged.
 */
export interface ModifierProvider {
  collect(ctx: HookContext, rng: Rng): readonly ActiveModifier[];
  /** Told every play once it is over (T2-07: effects that grow with catches). */
  observe?(play: ObservedPlay): void;
}

/** What a provider learns about a finished play. */
export interface ObservedPlay {
  readonly result: { readonly type: string };
  readonly players: { readonly target?: PlayerId; readonly tacklers?: readonly PlayerId[] };
  /** The drive the play belonged to (`GameState.driveNo`; T7-25: SACKED_THIS_DRIVE). */
  readonly drive?: number;
}

/** No abilities at all (the default). */
export const NO_ABILITIES: ModifierProvider = { collect: () => [] };
