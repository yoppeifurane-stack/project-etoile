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
  const order = (a: ActiveModifier, b: ActiveModifier) =>
    cmp(a.playerId, b.playerId) || cmp(a.abilityId, b.abilityId);
  // Already in order (the provider walks holders in id order): the stable sort would keep it.
  let sorted = true;
  for (let i = 1; i < mods.length && sorted; i++)
    if (order(mods[i - 1]!, mods[i]!) > 0) sorted = false;
  return sorted ? [...mods] : [...mods].sort(order);
}

/** The modifiers active at a hook, in id order. @see docs/03 §5.4 */
export function collectModifiers(
  provider: ModifierProvider,
  ctx: HookContext,
  rng: Rng,
): ActiveModifier[] {
  return sortModifiers(provider.collect(ctx, rng));
}

/**
 * The modifiers of several hooks for one resolution (T2-23). An effect without its own `hook`
 * matches every hook of its ability, so it is kept once (at the first hook listed); before
 * T2-23 it was counted once per hook. @see docs/03 §5.4
 */
export function collectHooks(
  provider: ModifierProvider,
  ctxOf: (hook: HookId) => HookContext,
  hooks: readonly HookId[],
  rng: Rng,
): ActiveModifier[] {
  if (hooks.length === 1) return collectModifiers(provider, ctxOf(hooks[0]!), rng);
  const seen = new Set<string>();
  const out: ActiveModifier[] = [];
  for (const hook of hooks)
    for (const m of collectModifiers(provider, ctxOf(hook), rng)) {
      if (m.effect !== undefined) {
        const k = `${m.playerId}\u0000${m.abilityId}\u0000${m.effect}`;
        if (seen.has(k)) continue;
        seen.add(k);
      }
      out.push(m);
    }
  return out;
}

type Of<O extends Modifier['op']> = ActiveModifier & {
  readonly modifier: Extract<Modifier, { op: O }>;
};

/**
 * Per list of modifiers, its sorted form by op and the ADD_ATTR sums (T2-17: `eff` reads them for
 * every attribute). A list is never changed once built except by `push` (the modifiers collected
 * during a play), so an entry is good while the length is the same.
 */
interface OpCache {
  readonly n: number;
  readonly byOp: Map<string, readonly ActiveModifier[]>;
  attr?: Map<string, number>;
}
const CACHE = new WeakMap<readonly ActiveModifier[], OpCache>();
function cacheOf(mods: readonly ActiveModifier[]): OpCache {
  let c = CACHE.get(mods);
  if (!c || c.n !== mods.length) {
    c = { n: mods.length, byOp: new Map() };
    CACHE.set(mods, c);
  }
  return c;
}

/** All modifiers in id order (cached). */
function sortedAll(mods: readonly ActiveModifier[]): readonly ActiveModifier[] {
  const c = cacheOf(mods);
  let l = c.byOp.get('*');
  if (!l) c.byOp.set('*', (l = sortModifiers(mods)));
  return l;
}

function ofOp<O extends Modifier['op']>(mods: readonly ActiveModifier[], op: O): readonly Of<O>[] {
  const c = cacheOf(mods);
  let l = c.byOp.get(op);
  if (!l) c.byOp.set(op, (l = sortedAll(mods).filter((m): m is Of<O> => m.modifier.op === op)));
  return l as readonly Of<O>[];
}

/**
 * ADD_LOGIT: each ability is its own contribution `ability:<ID>`; the running total on `check`
 * stays within ± `abilities.maxLogitPerCheck` (later abilities in id order are cut). With
 * `playerIds`, only those players' abilities count (a check between two players, T2-04).
 */
export function addAbilityLogits(
  p: Prob,
  mods: readonly ActiveModifier[],
  check: string,
  balance: BalanceConfig,
  playerIds?: readonly PlayerId[],
): Prob {
  const cap = balance.abilities.maxLogitPerCheck;
  let total = 0;
  let out = p;
  for (const m of ofOp(mods, 'ADD_LOGIT')) {
    if (m.modifier.check !== check) continue;
    if (playerIds && !playerIds.includes(m.playerId)) continue;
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
  if (mods.length === 0) return 0;
  const c = cacheOf(mods);
  if (!c.attr) {
    // The same additions in the same (id) order as summing one player's attribute at a time.
    const sums = new Map<string, number>();
    for (const m of ofOp(mods, 'ADD_ATTR')) {
      const k = `${m.playerId}\u0000${m.modifier.attr}`;
      sums.set(k, (sums.get(k) ?? 0) + m.modifier.value);
    }
    c.attr = sums;
  }
  const sum = c.attr.get(`${playerId}\u0000${attr}`) ?? 0;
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

/** ADD_YARDS total (yards) for a target such as `YAC_BASE`, one player's (T2-10d). */
export function yardsBonus(
  mods: readonly ActiveModifier[],
  target: string,
  playerId: PlayerId,
): number {
  let sum = 0;
  for (const m of ofOp(mods, 'ADD_YARDS'))
    if (m.modifier.target === target && m.playerId === playerId) sum += m.modifier.yards;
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

/**
 * Which abilities fired (once per holder, ability and hook), in id order. A team-wide effect
 * fires once for its holder, not for every teammate it reaches (T2-17).
 */
export function triggersOf(mods: readonly ActiveModifier[]): AbilityTrigger[] {
  const seen = new Map<string, Map<string, Set<string>>>();
  const unique: AbilityTrigger[] = [];
  for (const m of mods) {
    const playerId = m.holder ?? m.playerId;
    let byAbility = seen.get(playerId);
    if (!byAbility) seen.set(playerId, (byAbility = new Map()));
    let hooks = byAbility.get(m.abilityId);
    if (!hooks) byAbility.set(m.abilityId, (hooks = new Set()));
    if (hooks.has(m.hook)) continue;
    hooks.add(m.hook);
    unique.push({ playerId, abilityId: m.abilityId, hook: m.hook });
  }
  // A stable sort by holder, then ability (the order of the hooks stays as they fired).
  return unique.sort((a, b) => cmp(a.playerId, b.playerId) || cmp(a.abilityId, b.abilityId));
}

/**
 * REROLL on `check` (docs/03 §5.4, T2-04): the net mode of the active rerolls (advantages minus
 * disadvantages), or null. TRIGGER_EVENT STRIP counts as an advantage on `strip` and `fumble`.
 */
export function rerollMode(
  mods: readonly ActiveModifier[],
  check: string,
  playerIds?: readonly PlayerId[],
): 'ADVANTAGE' | 'DISADVANTAGE' | null {
  let net = 0;
  for (const m of sortModifiers(mods)) {
    if (playerIds && !playerIds.includes(m.playerId)) continue;
    const x = m.modifier;
    if (x.op === 'REROLL' && x.check === check) net += x.mode === 'ADVANTAGE' ? 1 : -1;
    if (
      x.op === 'TRIGGER_EVENT' &&
      x.event === 'STRIP' &&
      (check === 'strip' || check === 'fumble')
    )
      net++;
  }
  return net > 0 ? 'ADVANTAGE' : net < 0 ? 'DISADVANTAGE' : null;
}

/**
 * A yes/no check with chance `p` and an optional reroll: with advantage a miss draws again (yes
 * if either draw says yes), with disadvantage a yes draws again (yes only if both do). The second
 * draw happens only then, so a check without rerolls uses the rng exactly as before.
 */
export function rollCheck(rng: Rng, p: number, mode: 'ADVANTAGE' | 'DISADVANTAGE' | null): boolean {
  const first = rng.next() < p;
  if (mode === 'ADVANTAGE' && !first) return rng.next() < p;
  if (mode === 'DISADVANTAGE' && first) return rng.next() < p;
  return first;
}

/** SHIFT_ATTENTION total of one player for one target (SELF, SHORT, INTER, DEEP). */
export function attentionShift(
  mods: readonly ActiveModifier[],
  playerId: PlayerId,
  target: string,
): number {
  let sum = 0;
  for (const m of ofOp(mods, 'SHIFT_ATTENTION'))
    if (m.playerId === playerId && m.modifier.target === target) sum += m.modifier.value;
  return sum;
}

/** FORCE_ASSIGNMENT: whether `playerId` has the rule (e.g. CHIP) active. */
export function hasForcedAssignment(
  mods: readonly ActiveModifier[],
  playerId: PlayerId,
  rule: string,
): boolean {
  return ofOp(mods, 'FORCE_ASSIGNMENT').some(
    (m) => m.playerId === playerId && m.modifier.rule === rule,
  );
}

/** TRIGGER_EVENT: whether `playerId` has the event (e.g. BREAKAWAY) active. */
export function hasEvent(
  mods: readonly ActiveModifier[],
  playerId: PlayerId,
  event: string,
): boolean {
  return ofOp(mods, 'TRIGGER_EVENT').some(
    (m) => m.playerId === playerId && m.modifier.event === event,
  );
}
