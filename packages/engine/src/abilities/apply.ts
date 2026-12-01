/**
 * Applying active modifiers. Modifiers are always sorted by player id, then ability id, so the
 * result never depends on the order a provider returns them in (CLAUDE.md rule 1).
 * Stacking on one check / attribute is capped at ± balance.abilities (docs/04 §7.3).
 * @see docs/03_football_engine.md §5.4
 */
import type { BalanceConfig } from '@etoile/content';
import type { EffHooks } from '../effective/eff.ts';
import type { Prob } from '../prob/prob.ts';
import { clamp } from '../rng/dmath.ts';
import type { Rng } from '../rng/index.ts';
import type { AttrCode } from '../team/attrs.ts';
import type { PlayerId } from '../team/types.ts';
import type { ActiveModifier, HookContext, HookId, Modifier, ModifierProvider } from './hooks.ts';

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Sorted by player id, then ability id (stable within one ability). */
export function sortModifiers(mods: readonly ActiveModifier[]): ActiveModifier[] {
  return [...mods].sort((a, b) => cmp(a.playerId, b.playerId) || cmp(a.abilityId, b.abilityId));
}

/** The modifiers active at a hook, in id order. @see docs/03 §5.4 */
export function collectModifiers(
  provider: ModifierProvider,
  ctx: HookContext,
  rng: Rng,
): ActiveModifier[] {
  return sortModifiers(provider.collect(ctx, rng));
}

type Of<O extends Modifier['op']> = ActiveModifier & {
  readonly modifier: Extract<Modifier, { op: O }>;
};

function ofOp<O extends Modifier['op']>(mods: readonly ActiveModifier[], op: O): Of<O>[] {
  return sortModifiers(mods).filter((m): m is Of<O> => m.modifier.op === op);
}

/**
 * ADD_LOGIT: each ability is its own contribution `ability:<ID>`; the running total on `check`
 * stays within ± `abilities.maxLogitPerCheck` (later abilities in id order are cut).
 */
export function addAbilityLogits(
  p: Prob,
  mods: readonly ActiveModifier[],
  check: string,
  balance: BalanceConfig,
): Prob {
  const cap = balance.abilities.maxLogitPerCheck;
  let total = 0;
  let out = p;
  for (const m of ofOp(mods, 'ADD_LOGIT')) {
    if (m.modifier.check !== check) continue;
    const next = clamp(total + m.modifier.value, -cap, cap);
    const applied = next - total;
    total = next;
    if (applied !== 0) out = out.add(`ability:${m.abilityId}`, applied);
  }
  return out;
}

/** ADD_ATTR total for one player's attribute, within ± `abilities.maxAttrBonus`. */
export function attrBonus(
  mods: readonly ActiveModifier[],
  playerId: PlayerId,
  attr: AttrCode,
  balance: BalanceConfig,
): number {
  let sum = 0;
  for (const m of ofOp(mods, 'ADD_ATTR')) {
    if (m.playerId === playerId && m.modifier.attr === attr) sum += m.modifier.value;
  }
  const cap = balance.abilities.maxAttrBonus;
  return clamp(sum, -cap, cap);
}

/** eff() hooks that apply the ADD_ATTR modifiers of `mods`. @see docs/03 §5.2 */
export function effHooksFrom(mods: readonly ActiveModifier[], balance: BalanceConfig): EffHooks {
  return { abilities: (p, attr) => attrBonus(mods, p.id, attr, balance) };
}

/** ADD_SEP total (yards), optionally only from one player's abilities. */
export function separationBonus(mods: readonly ActiveModifier[], playerId?: PlayerId): number {
  let sum = 0;
  for (const m of ofOp(mods, 'ADD_SEP'))
    if (playerId === undefined || m.playerId === playerId) sum += m.modifier.value;
  return sum;
}

/** ADD_TIME total (seconds) for a target such as `RUSH_WIN` or `POCKET`, optionally only one player's. */
export function timeBonus(
  mods: readonly ActiveModifier[],
  target: string,
  playerId?: PlayerId,
): number {
  let sum = 0;
  for (const m of ofOp(mods, 'ADD_TIME')) {
    if (m.modifier.target === target && (playerId === undefined || m.playerId === playerId))
      sum += m.modifier.seconds;
  }
  return sum;
}

const uniqueSorted = (values: readonly string[]) => [...new Set(values)].sort(cmp);

/** SET_POLICY: the active policies, each once, sorted. */
export function activePolicies(mods: readonly ActiveModifier[]): string[] {
  return uniqueSorted(ofOp(mods, 'SET_POLICY').map((m) => m.modifier.policy));
}

/** GRANT_OPTION: the granted options, each once, sorted. */
export function grantedOptions(mods: readonly ActiveModifier[]): string[] {
  return uniqueSorted(ofOp(mods, 'GRANT_OPTION').map((m) => m.modifier.option));
}

/** One ability firing at one hook. */
export interface AbilityTrigger {
  readonly playerId: PlayerId;
  readonly abilityId: string;
  readonly hook: HookId;
}

/** Which abilities fired (once per player, ability and hook), in id order. */
export function triggersOf(mods: readonly ActiveModifier[]): AbilityTrigger[] {
  const seen = new Set<string>();
  const out: AbilityTrigger[] = [];
  for (const m of sortModifiers(mods)) {
    const key = `${m.playerId}\u0000${m.abilityId}\u0000${m.hook}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ playerId: m.playerId, abilityId: m.abilityId, hook: m.hook });
  }
  return out;
}
