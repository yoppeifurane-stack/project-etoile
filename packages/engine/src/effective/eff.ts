/**
 * Effective attributes: every in-match check uses eff(), not the raw rating.
 * @see docs/03_football_engine.md §5.2, §12.1; docs/04_players_abilities.md §2.0, §5.1
 */
import type { BalanceConfig } from '@etoile/content';
import { dmath } from '../rng/index.ts';
import type { GameState } from '../state/index.ts';
import { isMental, isPhysical, type AttrCode } from '../team/attrs.ts';
import type { PlayerSnapshot, Position } from '../team/types.ts';

/** The moment of the check. Every field is optional; a missing one has no effect. */
export interface EffContext {
  /** In-game energy 0–100 (docs/03 §12.1). Default 100. */
  readonly energy?: number;
  /** The player's team is at home (docs/03 §5.2). */
  readonly homeField?: boolean;
  /** Clutch situation (see isClutch). */
  readonly clutch?: boolean;
  /** The position the player is lined up at, for position fit. */
  readonly playingAs?: Position;
  /** The other player of a pair check (QB–receiver, OL–OL …), for chemistry. */
  readonly partner?: PlayerSnapshot;
}

/**
 * Places for later tasks to plug in (each returns attribute points; absent = 0):
 * scheme familiarity (docs/02 §9.5), chemistry (docs/04 §11), abilities' ADD_ATTR (§5.4, Phase 2).
 */
export interface EffHooks {
  readonly scheme?: (p: PlayerSnapshot, attr: AttrCode) => number;
  readonly chemistry?: (p: PlayerSnapshot, partner: PlayerSnapshot, attr: AttrCode) => number;
  readonly abilities?: (p: PlayerSnapshot, attr: AttrCode, ctx: EffContext) => number;
}

const NO_HOOKS: EffHooks = {};

/** The position-fit modifier: −positionFitK × (100 − proficiency) (−6 at 50). @see docs/04 §5.1 */
export function positionFitPenalty(proficiency: number, balance: BalanceConfig): number {
  return balance.eff.positionFitK * (proficiency - 100);
}

/**
 * Effective value of `attr` for `p` (clamped to `eff.min`–`eff.max`, 1–110). The player part
 * (rating, condition, scheme, position fit) is moved toward `eff.ratingCenter` by `eff.spread`;
 * abilities, chemistry and the situation (fatigue, home field, clutch) are then added at full
 * size (T2-10).
 * @see docs/03 §5.2
 */
export function eff(
  p: PlayerSnapshot,
  attr: AttrCode,
  ctx: EffContext,
  balance: BalanceConfig,
  hooks: EffHooks = NO_HOOKS,
): number {
  const e = balance.eff;
  const f = balance.fatigue;
  const mental = isMental(attr);
  const physical = isPhysical(attr);
  const energy = ctx.energy ?? 100;

  // The player.
  let talent = p.attrs[attr];
  talent += e.condition[p.condition];
  talent += hooks.scheme?.(p, attr) ?? 0;
  if (ctx.playingAs && !physical) talent += positionFitPenalty(p.fit[ctx.playingAs] ?? 0, balance);
  let v = e.ratingCenter + e.spread * (talent - e.ratingCenter);
  // Abilities and chemistry add at full size (T2-10): their values are set on the scale of
  // the effective value (docs/04 §7.2), like the situation below.
  if (ctx.partner && hooks.chemistry) v += hooks.chemistry(p, ctx.partner, attr);
  v += hooks.abilities?.(p, attr, ctx) ?? 0;
  // The situation.
  if (physical) v -= f.physK * Math.max(0, f.physThreshold - energy);
  if (mental) v -= f.mentalK * Math.max(0, f.mentalThreshold - energy);
  if (mental && ctx.homeField) v += e.homeMental;
  if (mental && ctx.clutch) v += e.clutch.k * (p.attrs.CMP - e.clutch.center);
  return dmath.clamp(v, e.min, e.max);
}

/**
 * Clutch: the last `eff.clutch.secondsLeft` of the 4th quarter with the margin within
 * `eff.clutch.maxMargin`, or any overtime period. @see docs/03 §5.2
 */
export function isClutch(gs: GameState, balance: BalanceConfig): boolean {
  if (gs.period >= 5) return true;
  const c = balance.eff.clutch;
  return (
    gs.period === 4 &&
    gs.clock <= c.secondsLeft &&
    Math.abs(gs.score.HOME - gs.score.AWAY) <= c.maxMargin
  );
}
