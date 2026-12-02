/**
 * Pass protection and the pass rush: who blocks whom, blitz pickups, rush win times, free
 * rushers, and when the pressure reaches the quarterback.
 * @see docs/03_football_engine.md §6.2
 */
import type { BalanceConfig, DefCall, DefSlot, Front, OffPlay, OffSlot } from '@etoile/content';
import {
  addAbilityLogits,
  effHooksFrom,
  hasEvent,
  hasForcedAssignment,
  timeBonus,
} from '../../abilities/apply.ts';
import type { ActiveModifier } from '../../abilities/hooks.ts';
import type { ChemistryBoosts } from '../../team/chemistry.ts';
import { eff, type EffContext } from '../../effective/eff.ts';
import { FactorLog, Prob } from '../../prob/prob.ts';
import { clamp } from '../../rng/dmath.ts';
import type { Rng } from '../../rng/index.ts';
import type { Lineup } from '../../team/lineup.ts';
import { SLOT_POSITION, type PlayerId, type PlayerSnapshot, type Slot } from '../../team/types.ts';

const OL: readonly OffSlot[] = ['LT', 'LG', 'C', 'RG', 'RT'];
const NON_ELIGIBLE: ReadonlySet<Slot> = new Set(['QB', ...OL]);
/** Linemen facing 1–4 defensive linemen, left to right; 5 or more use all five. @see §6.2.1 */
const OL_FOR_DL: Readonly<Record<number, readonly OffSlot[]>> = {
  1: ['C'],
  2: ['LG', 'RG'],
  3: ['LT', 'C', 'RT'],
  4: ['LT', 'LG', 'RG', 'RT'],
};
/** Spare-lineman search order for a rusher lined up in the middle. */
const CENTER_FIRST: readonly OffSlot[] = ['C', 'LG', 'RG', 'LT', 'RT'];

/** Players, play and call for one snap. */
export interface ProtectionScene {
  readonly offense: Lineup;
  readonly defense: Lineup;
  readonly play: OffPlay;
  readonly call: DefCall;
  readonly front: Front;
  /** PASS_RUSH modifiers, for FORCE_ASSIGNMENT CHIP (T2-04). */
  readonly mods?: readonly ActiveModifier[];
}

export interface Protection {
  /** Rushers taken by linemen (the first blocker; a second one = double team), in front order. */
  readonly blocks: readonly { readonly rusher: DefSlot; readonly blockers: readonly OffSlot[] }[];
  /** Rushers left to a back or tight end who stayed in (subject to the pickup check). */
  readonly pickups: readonly { readonly rusher: DefSlot; readonly back: OffSlot }[];
  /** Rushers nobody is assigned to: free rushers. */
  readonly unblocked: readonly DefSlot[];
  /** Eligible players who stay in to block. */
  readonly stayIn: readonly OffSlot[];
  /** Check-release players who release because there is no blitz. */
  readonly releases: readonly OffSlot[];
}

const isDL = (front: Front, slot: Slot) => {
  const pos = front.slots.find((s) => s.slot === slot)?.position;
  return pos === 'DE' || pos === 'DT';
};

/** Rating-based rush edge (no context), to pick the tougher rusher for a double team. */
function expectedEdge(r: PlayerSnapshot, b: PlayerSnapshot): number {
  const a = r.attrs;
  const o = b.attrs;
  const power = 0.7 * a.PMV + 0.3 * a.STR - (0.7 * o.PBP + 0.3 * o.STR);
  const finesse = 0.6 * a.FMV + 0.2 * a.ACC + 0.2 * a.AGI - (0.7 * o.PBF + 0.3 * o.AGI);
  return Math.max(power, finesse);
}

/**
 * Who blocks whom (no randomness). Linemen take the defensive linemen first (by count: see
 * OL_FOR_DL), then other rushers from their side; spare linemen double the tougher neighbour;
 * backs and tight ends who stayed in take the rest (pickup check); anyone left is free.
 * @see docs/03 §6.2.1
 */
export function assignProtection(scene: ProtectionScene): Protection {
  const { offense, defense, play, call, front } = scene;
  const rushers = front.slots
    .map((s) => s.slot)
    .filter((s) => call.assignments[s]?.role === 'RUSH');
  const blitz = call.blitz !== undefined;

  // Eligible players: no route → block; check-release → block only against a blitz.
  const stayIn: OffSlot[] = [];
  const releases: OffSlot[] = [];
  for (const slot of Object.keys(SLOT_POSITION) as OffSlot[]) {
    if (!(slot in offense) || NON_ELIGIBLE.has(slot)) continue;
    const route = play.routes?.[slot];
    if (!route) stayIn.push(slot);
    else if (route.blitzCheck) (blitz ? stayIn : releases).push(slot);
  }

  const assigned = new Map<DefSlot, OffSlot[]>();
  const taken = new Set<OffSlot>();
  const dl = rushers.filter((s) => isDL(front, s));
  const lineFor = dl.length >= 5 ? OL : (OL_FOR_DL[dl.length] ?? []);
  dl.slice(0, lineFor.length).forEach((rusher, i) => {
    assigned.set(rusher, [lineFor[i]!]);
    taken.add(lineFor[i]!);
  });

  const left: DefSlot[] = [];
  for (const rusher of rushers) {
    if (assigned.has(rusher)) continue;
    const free = OL.filter((o) => !taken.has(o));
    const pick = rusher.endsWith('_L')
      ? free[0]
      : rusher.endsWith('_R')
        ? free[free.length - 1]
        : CENTER_FIRST.find((o) => !taken.has(o));
    if (pick) {
      assigned.set(rusher, [pick]);
      taken.add(pick);
    } else left.push(rusher);
  }

  // Spare linemen help a neighbour: the tougher of the two adjacent rushers (left on a tie).
  for (const spare of OL.filter((o) => !taken.has(o))) {
    const i = OL.indexOf(spare);
    const candidates = [OL[i - 1], OL[i + 1]]
      .map((o) => [...assigned].find(([, bl]) => bl.length === 1 && bl[0] === o))
      .filter((x): x is [DefSlot, OffSlot[]] => x !== undefined);
    let best: [DefSlot, OffSlot[]] | undefined;
    let bestEdge = -Infinity;
    for (const c of candidates) {
      const edge = expectedEdge(defense[c[0]]!, offense[c[1][0]!]!);
      if (edge > bestEdge) [best, bestEdge] = [c, edge];
    }
    if (best) {
      best[1].push(spare);
      taken.add(spare);
    }
  }

  const backs = [...stayIn];
  const pickups: { rusher: DefSlot; back: OffSlot }[] = [];
  const unblocked: DefSlot[] = [];
  for (const rusher of left) {
    const back = backs.shift();
    if (back) pickups.push({ rusher, back });
    else unblocked.push(rusher);
  }
  // FORCE_ASSIGNMENT CHIP (T2-04): a back who stayed in and has nobody to pick up helps on that
  // rusher (a double team), in front order.
  for (const rusher of rushers) {
    const blockers = assigned.get(rusher);
    if (!blockers || backs.length === 0) continue;
    if (!hasForcedAssignment(scene.mods ?? [], defense[rusher]!.id, 'CHIP')) continue;
    blockers.push(backs.shift()!);
  }

  return {
    blocks: rushers
      .filter((r) => assigned.has(r))
      .map((rusher) => ({ rusher, blockers: assigned.get(rusher)! })),
    pickups,
    unblocked,
    stayIn,
    releases,
  };
}

/** The game situation the ratings are read in. */
export interface RushSituation {
  readonly offenseHome: boolean;
  readonly clutch: boolean;
  /** Neutral site: nobody gets the home-field bonus (docs/03 §1.1 options.neutralSite). */
  readonly neutral?: boolean;
  /** In-game energy by player (docs/03 §12.1, T1-20; missing = 100). */
  readonly energy?: ReadonlyMap<PlayerId, number>;
  /** Chemistry boosts of this snap (docs/04 §11, T2-09; none without team chemistry). */
  readonly chem?: ChemistryBoosts;
}

export interface RushContext {
  readonly balance: BalanceConfig;
  readonly rng: Rng;
  readonly situation: RushSituation;
  /** Ability modifiers active at PASS_RUSH (docs/03 §5.4). */
  readonly mods: readonly ActiveModifier[];
}

/** Reads `p`'s effective attributes in this situation (offense = the player's side has the ball). */
export function effOf(ctx: RushContext, p: PlayerSnapshot, slot: Slot, offense: boolean) {
  const energy = ctx.situation.energy?.get(p.id);
  const situation: EffContext = {
    homeField: !ctx.situation.neutral && offense === ctx.situation.offenseHome,
    clutch: ctx.situation.clutch,
    ...(energy !== undefined ? { energy } : {}),
    ...(SLOT_POSITION[slot] ? { playingAs: SLOT_POSITION[slot] } : {}),
  };
  const hooks = effHooksFrom(ctx.mods, ctx.balance);
  return (attr: Parameters<typeof eff>[1]) => eff(p, attr, situation, ctx.balance, hooks);
}

/**
 * Seconds until `rusher` beats `blocker` one-on-one: the better of power and finesse against
 * this blocker; a double team adds `rush.doubleTeamBonus`. @see docs/03 §6.2.2
 */
export function rushWinTime(
  rusher: PlayerSnapshot,
  rusherSlot: Slot,
  blocker: PlayerSnapshot,
  blockerSlot: Slot,
  doubled: boolean,
  ctx: RushContext,
): number {
  const R = ctx.balance.rush;
  const r = effOf(ctx, rusher, rusherSlot, false);
  const b = effOf(ctx, blocker, blockerSlot, true);
  // Chemistry with the neighbouring linemen (T2-09) adds to the blocker's PBP and PBF.
  const bb = ctx.situation.chem?.block.get(blocker.id) ?? 0;
  const power = 0.7 * r('PMV') + 0.3 * r('STR') - (0.7 * (b('PBP') + bb) + 0.3 * b('STR'));
  const finesse =
    0.6 * r('FMV') + 0.2 * r('ACC') + 0.2 * r('AGI') - (0.7 * (b('PBF') + bb) + 0.3 * b('AGI'));
  const mu = R.base - R.k * Math.max(power, finesse);
  const win = clamp(
    ctx.rng.normal(mu, R.sigma) + timeBonus(ctx.mods, 'RUSH_WIN', rusher.id),
    R.minWin,
    R.maxWin,
  );
  // TRIGGER_EVENT SURE_WIN (DL_SACK_QUEEN, T2-07): one-on-one, the rusher wins as fast as anyone can.
  if (!doubled && hasEvent(ctx.mods, rusher.id, 'SURE_WIN')) return R.minWin;
  // ADD_TIME BLOCK_HOLD (OL_WALL, T2-06): the blocker holds longer.
  return win + (doubled ? R.doubleTeamBonus : 0) + timeBonus(ctx.mods, 'BLOCK_HOLD', blocker.id);
}

export interface RushInput extends ProtectionScene {
  readonly balance: BalanceConfig;
  readonly rng: Rng;
  readonly situation: RushSituation;
  readonly mods?: readonly ActiveModifier[];
  /** The quarterback read the blitz: the protection slides (+presnap.hotPickupBonus on pickups, T1-16). */
  readonly hotRead?: boolean;
  readonly flog?: FactorLog;
}

export interface RusherResult {
  readonly slot: DefSlot;
  readonly playerId: PlayerId;
  /** Who blocked this rusher (empty when free). */
  readonly blockers: readonly PlayerId[];
  readonly free: boolean;
  /** Seconds to beat the block (null when free). */
  readonly winTime: number | null;
  /** Seconds from the snap to the quarterback. */
  readonly arrival: number;
  /** A back or tight end who stayed in took this rusher: who, and whether she held (T2-10d). */
  readonly pickup?: { readonly back: PlayerId; readonly held: boolean };
}

export interface RushResult {
  readonly protection: Protection;
  /** In front order. */
  readonly rushers: readonly RusherResult[];
  /** Earliest arrival plus pocket presence and POCKET abilities. */
  readonly tPressure: number;
  /** The first rusher to arrive. */
  readonly pressurer: PlayerId;
  readonly dropTime: number;
}

/** Dropback seconds for a drop type. @see docs/03 §6.2.3 */
export function dropTime(drop: NonNullable<OffPlay['drop']>, balance: BalanceConfig): number {
  return balance.drop[drop];
}

/**
 * The whole rush for one dropback. Random draws in front order: pickup check, then win time
 * (or free-rusher time) per rusher. @see docs/03 §6.2
 */
export function resolveRush(input: RushInput): RushResult {
  const { offense, defense, play, balance, rng } = input;
  const R = balance.rush;
  const ctx: RushContext = { balance, rng, situation: input.situation, mods: input.mods ?? [] };
  const protection = assignProtection(input);
  const qb = offense.QB;
  if (!qb) throw new Error('no quarterback on the field');
  if (!play.drop) throw new Error(`${play.id} has no drop (not a pass play)`);
  const boot = play.drop === 'BOOT';

  const rushers: RusherResult[] = [];
  for (const slot of input.front.slots.map((s) => s.slot)) {
    const block = protection.blocks.find((b) => b.rusher === slot);
    const pickup = protection.pickups.find((p) => p.rusher === slot);
    if (!block && !pickup && !protection.unblocked.includes(slot)) continue;
    const rusher = defense[slot]!;
    const r = effOf(ctx, rusher, slot, false);
    const delay = boot && slot.endsWith('_L') ? R.bootBacksideDelay : 0;

    let blockerSlots: OffSlot[] = block ? [...block.blockers] : [];
    let picked: RusherResult['pickup'];
    if (pickup) {
      const back = offense[pickup.back]!;
      const bk = effOf(ctx, back, pickup.back, true);
      const P = balance.pickup;
      let prob = Prob.logit('pickup', P.base)
        .add('pickup.awareness', P.k_awr * (bk('AWR') - 70))
        .add('pickup.blocking', P.k_block * ((bk('PBP') + bk('PBF')) / 2 - 70));
      if (input.hotRead) prob = prob.add('pickup.hotRead', balance.presnap.hotPickupBonus);
      // Only the back's and the rusher's own abilities count on this pickup (T2-10d).
      prob = addAbilityLogits(prob, ctx.mods, 'pickup', balance, [back.id, rusher.id]);
      if (input.flog) prob.record(input.flog);
      const held = rng.next() < prob.value;
      if (held) blockerSlots = [pickup.back];
      picked = { back: back.id, held };
    }

    if (blockerSlots.length === 0) {
      const arrival =
        R.freeRusherBase +
        rng.uniform(0, R.freeRusherSpread) -
        R.freeRusherSpdK * (r('SPD') - 70) +
        delay +
        // ADD_TIME FREE_ARRIVAL (LB_BLITZER, T2-10d): a free rusher gets there sooner.
        timeBonus(ctx.mods, 'FREE_ARRIVAL', rusher.id);
      rushers.push({
        slot,
        playerId: rusher.id,
        blockers: [],
        free: true,
        winTime: null,
        arrival,
        ...(picked ? { pickup: picked } : {}),
      });
      continue;
    }
    const first = blockerSlots[0]!;
    const winTime = rushWinTime(rusher, slot, offense[first]!, first, blockerSlots.length > 1, ctx);
    const travel = clamp(
      R.travelBase - R.travelK * ((r('ACC') + r('SPD')) / 2 - 70),
      R.travelMin,
      R.travelMax,
    );
    rushers.push({
      slot,
      playerId: rusher.id,
      blockers: blockerSlots.map((s) => offense[s]!.id),
      free: false,
      winTime,
      arrival: winTime + travel + delay,
      ...(picked ? { pickup: picked } : {}),
    });
  }
  if (rushers.length === 0) throw new Error(`${input.call.id} has no rushers`);

  let first = rushers[0]!;
  for (const x of rushers) if (x.arrival < first.arrival) first = x;
  const q = effOf(ctx, qb, 'QB', true);
  const tPressure =
    first.arrival + R.pocketK * (q('PKT') - 70) + timeBonus(ctx.mods, 'POCKET', qb.id);
  return {
    protection,
    rushers,
    tPressure,
    pressurer: first.playerId,
    dropTime: dropTime(play.drop, balance),
  };
}
