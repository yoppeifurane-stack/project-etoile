/**
 * Ability hook points and the modifier vocabulary.
 * The abilities (JSON, conditions, proc chance, limits) are Phase 2 (T2-04); this is the frame.
 * @see docs/03_football_engine.md §5.4, docs/04_players_abilities.md §7.3
 */
import type { Rng } from '../rng/index.ts';
import type { GameState } from '../state/index.ts';
import type { AttrCode } from '../team/attrs.ts';
import type { PlayerId } from '../team/types.ts';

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
  | { readonly op: 'SET_POLICY'; readonly policy: string }
  | { readonly op: 'REROLL'; readonly check: string; readonly mode: 'ADVANTAGE' | 'DISADVANTAGE' }
  | { readonly op: 'SHIFT_ATTENTION'; readonly target: string; readonly value: number }
  | { readonly op: 'FORCE_ASSIGNMENT'; readonly rule: string }
  | { readonly op: 'GRANT_OPTION'; readonly option: string }
  | { readonly op: 'TRIGGER_EVENT'; readonly event: string };

export type ModifierOp = Modifier['op'];

export const MODIFIER_OPS: readonly ModifierOp[] = [
  'ADD_ATTR', 'ADD_LOGIT', 'ADD_SEP', 'ADD_TIME', 'SET_POLICY',
  'REROLL', 'SHIFT_ATTENTION', 'FORCE_ASSIGNMENT', 'GRANT_OPTION', 'TRIGGER_EVENT',
]; // prettier-ignore

/** A modifier from one player's ability, active at one hook. */
export interface ActiveModifier {
  readonly playerId: PlayerId;
  readonly abilityId: string;
  readonly hook: HookId;
  readonly modifier: Modifier;
}

/**
 * The situation at a hook. Later tasks add who is involved (passer, target, rusher …) as their
 * resolvers start calling the hooks.
 */
export interface HookContext {
  readonly hook: HookId;
  readonly state: GameState;
}

/**
 * Answers "which modifiers are active at this hook". T2-04 implements it from content/abilities
 * (conditions, proc chance with the given rng, limits). A provider that has nothing to return
 * must not touch the rng, so a match without abilities is unchanged.
 */
export interface ModifierProvider {
  collect(ctx: HookContext, rng: Rng): readonly ActiveModifier[];
}

/** No abilities at all (the default). */
export const NO_ABILITIES: ModifierProvider = { collect: () => [] };
