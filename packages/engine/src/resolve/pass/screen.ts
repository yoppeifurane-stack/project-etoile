/**
 * Screens: the blockers on the screen's side (linemen who release, receivers on that side)
 * against the defenders near it. Rushers and deep zone defenders are not near, so a blitz
 * leaves the screen fewer defenders to beat. Who is free becomes the first tackler; the catch
 * and the tackle chain are the usual ones (§6.8.4, §6.9) and are called from resolvePass.
 * @see docs/03_football_engine.md §6.10.2
 */
import type {
  Alignment,
  DefCall,
  DefSlot,
  OffPlay,
  OffSlot,
  RoleTemplate,
  Route,
} from '@etoile/content';
import { addAbilityLogits } from '../../abilities/apply.ts';
import { FactorLog, Prob } from '../../prob/prob.ts';
import type { Lineup } from '../../team/lineup.ts';
import { SLOT_POSITION, type Slot } from '../../team/types.ts';
import { matchMan, routeRunners, type ResolveContext } from './man.ts';
import { effOf } from './rush.ts';
import { zoneDefenders, type Cell } from './zone.ts';

export type ScreenSide = 'L' | 'M' | 'R';

const SLOT_ORDER = Object.keys(SLOT_POSITION) as Slot[];
const COLUMN: Readonly<Record<Alignment, number>> = {
  WL: 0, SL: 1, MD: 2, SR: 3, WR: 4, INLINE_L: 1, INLINE_R: 3, BF: 2, OL: 2,
}; // prettier-ignore

/** Linemen in the order they release toward each side. */
const LINEMEN: Readonly<Record<ScreenSide, readonly OffSlot[]>> = {
  L: ['LT', 'LG', 'C', 'RG', 'RT'],
  M: ['C', 'LG', 'RG', 'LT', 'RT'],
  R: ['RT', 'RG', 'C', 'LG', 'LT'],
};

/** The short cells on each side of the screen. @see docs/03 §4.2 */
const SIDE_CELLS: Readonly<Record<ScreenSide, readonly Cell[]>> = {
  L: ['WL-S', 'SL-S'],
  M: ['SL-S', 'MD-S', 'SR-S'],
  R: ['SR-S', 'WR-S'],
};

/** Which side of the formation an alignment is on (the middle and the backfield are M). */
export function sideOf(alignment: Alignment): ScreenSide {
  const c = COLUMN[alignment];
  return c < 2 ? 'L' : c > 2 ? 'R' : 'M';
}

export interface ScreenInput extends ResolveContext {
  readonly offense: Lineup;
  readonly defense: Lineup;
  readonly alignment: Readonly<Partial<Record<OffSlot, Alignment>>>;
  readonly play: OffPlay;
  readonly call: DefCall;
  readonly roles: readonly RoleTemplate[];
  readonly routes: readonly Route[];
  /** The screen's receiver. */
  readonly target: OffSlot;
  readonly flog?: FactorLog;
}

export interface ScreenBlock {
  readonly blocker: OffSlot;
  readonly defender: DefSlot;
  readonly won: boolean;
}

export interface ScreenSetup {
  readonly side: ScreenSide;
  /** Receivers on the side (slot order), then the linemen who release (route.screenOl). */
  readonly blockers: readonly OffSlot[];
  /** Nearby defenders, the most dangerous first. */
  readonly near: readonly DefSlot[];
  readonly blocks: readonly ScreenBlock[];
  /** Nearby defenders nobody blocked (first tacklers, in `near` order). */
  readonly unblocked: readonly DefSlot[];
  /** Pursuit after them, up to `screen.maxTacklers` tacklers in all. */
  readonly pursuit: readonly DefSlot[];
}

/**
 * Blockers vs nearby defenders. Near: not rushing, not a deep zone, and either an underneath
 * zone with responsibility on the side's short cells, a man defender on the target or on a
 * receiver on that side, or a spy (middle screens). Each blocker takes the next near defender:
 * `screenBlock` = blockBase + blockK × (IMB − BSH) + RUN_BLOCK abilities. One draw per block.
 * @see docs/03 §6.10.2
 */
export function screenBlocks(input: ScreenInput): ScreenSetup {
  const { offense, defense, alignment, play, call, balance, rng } = input;
  const S = balance.screen;
  const targetAlign = alignment[input.target];
  if (!targetAlign) throw new Error(`${play.id}: ${input.target} is not aligned`);
  const side = sideOf(targetAlign);
  const routeId = play.routes?.[input.target]?.route;
  const route = input.routes.find((r) => r.id === routeId);
  if (!route || route.class !== 'SCREEN')
    throw new Error(`${play.id}: ${input.target} has no screen route`);

  const runners = routeRunners(play, call);
  const sameSide = (s: OffSlot) => {
    const a = alignment[s];
    return a !== undefined && sideOf(a) === side;
  };
  const receivers = runners.filter((s) => s !== input.target && side !== 'M' && sameSide(s));
  const linemen = LINEMEN[side].filter((s) => offense[s]).slice(0, route.screenOl ?? 0);
  const blockers = [...receivers, ...linemen];

  // Who is near, and how dangerous: a man defender on the target first, then by responsibility.
  const zones = zoneDefenders(call, input.roles, defense);
  const man = matchMan({ alignment, play, call });
  const onSide = new Set<OffSlot>([input.target, ...runners.filter(sameSide)]);
  const scored: { slot: DefSlot; onTarget: boolean; score: number; order: number }[] = [];
  SLOT_ORDER.forEach((slot, order) => {
    const d = slot as DefSlot;
    const a = call.assignments[d];
    if (!a || !defense[d] || a.role === 'RUSH') return;
    const zone = zones.find((z) => z.slot === d);
    if (zone) {
      if (zone.kind === 'DEEP_ZONE') return;
      const score = SIDE_CELLS[side].reduce((t, c) => t + (zone.resp.get(c) ?? 0), 0);
      if (score > 0) scored.push({ slot: d, onTarget: false, score, order });
      return;
    }
    const pair = man.pairs.find((p) => p.defender === d);
    if (pair) {
      if (onSide.has(pair.receiver))
        scored.push({ slot: d, onTarget: pair.receiver === input.target, score: 1, order });
      return;
    }
    if (a.role === 'SPY' && side === 'M')
      scored.push({ slot: d, onTarget: false, score: 1, order });
  });
  scored.sort(
    (x, y) => Number(y.onTarget) - Number(x.onTarget) || y.score - x.score || x.order - y.order,
  );
  const near = scored.map((x) => x.slot);

  const blocks: ScreenBlock[] = [];
  for (let i = 0; i < Math.min(blockers.length, near.length); i++) {
    const blocker = blockers[i]!;
    const defender = near[i]!;
    const b = effOf(input, offense[blocker]!, blocker, true);
    const d = effOf(input, defense[defender]!, defender, false);
    let p = Prob.logit('screenBlock', S.blockBase).add(
      'screenBlock.matchup',
      S.blockK * (b('IMB') - d('BSH')),
    );
    p = addAbilityLogits(p, input.mods, 'screenBlock', balance);
    if (input.flog) p.record(input.flog);
    blocks.push({ blocker, defender, won: rng.next() < p.value });
  }
  const held = new Set(blocks.filter((b) => b.won).map((b) => b.defender));
  const unblocked = near.filter((d) => !held.has(d));

  // Pursuit: the other defenders who did not rush, underneath first, deep zones last.
  const deep = new Set(zones.filter((z) => z.kind === 'DEEP_ZONE').map((z) => z.slot));
  const others = (SLOT_ORDER as DefSlot[]).filter(
    (d) =>
      defense[d] &&
      call.assignments[d] &&
      call.assignments[d]!.role !== 'RUSH' &&
      !near.includes(d),
  );
  const pursuit = [...others.filter((d) => !deep.has(d)), ...others.filter((d) => deep.has(d))];
  return {
    side,
    blockers,
    near,
    blocks,
    unblocked,
    pursuit: pursuit.slice(0, Math.max(0, S.maxTacklers - unblocked.length)),
  };
}
