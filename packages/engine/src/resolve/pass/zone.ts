/**
 * Zone coverage: the catch cell of a route, each zone defender's responsibility by cell,
 * attention split among receivers (floods), and zone separation.
 * @see docs/03_football_engine.md §4.2, §6.5
 */
import type { Alignment, DefCall, DefSlot, OffSlot, RoleTemplate, Route } from '@etoile/content';
import { attentionShift, separationBonus } from '../../abilities/apply.ts';
import type { ActiveModifier } from '../../abilities/hooks.ts';
import { clamp } from '../../rng/dmath.ts';
import type { Lineup } from '../../team/lineup.ts';
import { SLOT_POSITION, type PlayerId, type PlayerSnapshot, type Slot } from '../../team/types.ts';
import type { ResolveContext, RouteRun } from './man.ts';
import { effOf } from './rush.ts';

const COLUMNS = ['WL', 'SL', 'MD', 'SR', 'WR'] as const;
type Column = (typeof COLUMNS)[number];
type Band = 'S' | 'I' | 'D';

/** A pass-grid cell (`WL-D` …) or the backfield. @see docs/03 §4.2 */
export type Cell = `${Column}-${Band}` | 'BF';

const START: Readonly<Record<Alignment, number>> = {
  WL: 0, SL: 1, MD: 2, SR: 3, WR: 4, INLINE_L: 1, INLINE_R: 3, BF: 2, OL: 2,
}; // prettier-ignore

/**
 * Where the ball is caught: the alignment column moved by the route (IN / OUT by the smaller
 * column count, 1 if none; CROSS mirrors; MIDDLE goes to MD; from MD, OUT goes right), depth
 * band by route class (SHORT → S, INTER → I, DEEP → D, SCREEN → backfield).
 * @see docs/03 §4.2
 */
export function catchCell(alignment: Alignment, route: Route): Cell {
  if (route.class === 'SCREEN' || route.lateral.dir === 'BF') return 'BF';
  const start = START[alignment];
  const leftSide = start < 2;
  const n = route.lateral.cols?.min ?? 1;
  let col = start;
  switch (route.lateral.dir) {
    case 'IN':
      col = leftSide ? start + n : start - n;
      break;
    case 'OUT':
      col = leftSide ? start - n : start + n;
      break;
    case 'CROSS':
      col = 4 - start;
      break;
    case 'MIDDLE':
      col = 2;
      break;
    case 'NONE':
      break;
  }
  const band: Band = route.class === 'SHORT' ? 'S' : route.class === 'INTER' ? 'I' : 'D';
  return `${COLUMNS[clamp(col, 0, 4)]!}-${band}`;
}

/** Relative template columns → absolute columns for a side. Middle roles cover both sides. */
const REL: Readonly<Record<'L' | 'R' | 'M', Readonly<Record<string, readonly Column[]>>>> = {
  L: { W: ['WL'], S: ['SL'], MD: ['MD'], S_FAR: ['SR'], W_FAR: ['WR'] },
  R: { W: ['WR'], S: ['SR'], MD: ['MD'], S_FAR: ['SL'], W_FAR: ['WL'] },
  M: { W: ['WL', 'WR'], S: ['SL', 'SR'], MD: ['MD'], S_FAR: ['SL', 'SR'], W_FAR: ['WL', 'WR'] },
};

/** A role template's responsibility (0–1) per absolute cell. @see docs/03 §6.5.1 */
export function respCells(template: RoleTemplate, side: 'L' | 'M' | 'R'): Map<Cell, number> {
  const out = new Map<Cell, number>();
  for (const c of template.cells) {
    for (const col of REL[side][c.col]!) {
      const cell: Cell = `${col}-${c.depth}`;
      out.set(cell, Math.max(out.get(cell) ?? 0, c.resp));
    }
  }
  return out;
}

export interface ZoneDefender {
  readonly slot: DefSlot;
  readonly player: PlayerSnapshot;
  readonly roleId: string;
  readonly kind: 'DEEP_ZONE' | 'UNDER_ZONE';
  readonly resp: ReadonlyMap<Cell, number>;
}

const SLOT_ORDER = Object.keys(SLOT_POSITION) as Slot[];

/** The call's zone defenders (deep and underneath zone roles), in slot order. */
export function zoneDefenders(
  call: DefCall,
  roles: readonly RoleTemplate[],
  defense: Lineup,
): ZoneDefender[] {
  const byId = new Map(roles.map((r) => [r.id, r]));
  const out: ZoneDefender[] = [];
  for (const slot of SLOT_ORDER as DefSlot[]) {
    const a = call.assignments[slot];
    const t = a && byId.get(a.role);
    if (!a || !t || (t.kind !== 'DEEP_ZONE' && t.kind !== 'UNDER_ZONE')) continue;
    const player = defense[slot];
    if (!player) throw new Error(`no player in ${slot}`);
    out.push({ slot, player, roleId: t.id, kind: t.kind, resp: respCells(t, a.side ?? 'M') });
  }
  return out;
}

/** clamp(((ZCV + PRC) / 2 - center) / scale, 0, max). @see docs/03 §6.5.3 */
export function patternMatch(p: PlayerSnapshot, slot: Slot, ctx: ResolveContext): number {
  const Z = ctx.balance.zone;
  const e = effOf(ctx, p, slot, false);
  const base = clamp(
    ((e('ZCV') + e('PRC')) / 2 - Z.patternCenter) / Z.patternScale,
    0,
    Z.patternMax,
  );
  // CB–S chemistry (T2-09).
  return clamp(base + (ctx.situation.chem?.pattern.get(p.id) ?? 0), 0, 1);
}

/** qualityBase + qualityK × ZCV (ZCV 50 → 0.8, 99 → about 1.0). @see docs/03 §6.5.3 */
export function zoneQuality(p: PlayerSnapshot, slot: Slot, ctx: ResolveContext): number {
  const Z = ctx.balance.zone;
  return Z.qualityBase + Z.qualityK * effOf(ctx, p, slot, false)('ZCV');
}

/** A route runner as zone attention sees it. */
export interface ZoneTarget {
  readonly slot: OffSlot | string;
  readonly cell: Cell;
  readonly readyTime: number;
  /** For SHIFT_ATTENTION (T2-04): who runs it and the route's class. */
  readonly playerId?: PlayerId;
  readonly routeClass?: string;
}

/**
 * Attention weight of `target` for `d` (T2-04): 1 + SHIFT_ATTENTION SELF of the receiver (a decoy
 * draws eyes) + the defender's SHIFT_ATTENTION toward the route's class (SHORT, INTER, DEEP);
 * at least 0.1. 1 without abilities.
 */
export function attentionWeight(
  d: { readonly player?: PlayerSnapshot },
  t: ZoneTarget,
  mods: readonly ActiveModifier[] | undefined,
): number {
  if (!mods || mods.length === 0) return 1;
  let w = 1;
  if (t.playerId) w += attentionShift(mods, t.playerId, 'SELF');
  if (d.player && t.routeClass) w += attentionShift(mods, d.player.id, t.routeClass);
  return Math.max(0.1, w);
}

/**
 * The share of `d`'s attention `target` gets: 1 / k, where k receivers (target included) are in
 * d's area (responsibility ≥ zone.areaThreshold) within zone.flowWindow seconds of each other;
 * 1 when the target is not in the area. With SHIFT_ATTENTION (T2-04) the share is the target's
 * weight over the weights of those k receivers. @see docs/03 §6.5.3
 */
export function attentionShare(
  d: { readonly resp: ReadonlyMap<Cell, number>; readonly player?: PlayerSnapshot },
  target: ZoneTarget,
  all: readonly ZoneTarget[],
  balance: ResolveContext['balance'],
  mods?: readonly ActiveModifier[],
): number {
  const Z = balance.zone;
  const inArea = (t: ZoneTarget) => (d.resp.get(t.cell) ?? 0) >= Z.areaThreshold;
  if (!inArea(target)) return 1;
  const peers = all.filter(
    (t) => inArea(t) && Math.abs(t.readyTime - target.readyTime) <= Z.flowWindow,
  );
  if (!mods || mods.length === 0) return 1 / Math.max(1, peers.length);
  const total = peers.reduce((s, t) => s + attentionWeight(d, t, mods), 0);
  return total > 0 ? attentionWeight(d, target, mods) / total : 1;
}

export interface ZoneLoad {
  /** Σ resp × attention' × quality, before the maxLoad cap. */
  readonly load: number;
  /** Defenders with any responsibility for the cell (for awareness and abilities). */
  readonly near: readonly ZoneDefender[];
  /** The defender with the biggest share of the load, or null. */
  readonly primary: ZoneDefender | null;
}

/** The zone load on one target. @see docs/03 §6.5.3–6.5.4 */
export function zoneLoad(
  target: ZoneTarget,
  all: readonly ZoneTarget[],
  defenders: readonly ZoneDefender[],
  ctx: ResolveContext,
): ZoneLoad {
  let load = 0;
  let primary: ZoneDefender | null = null;
  let best = 0;
  const near: ZoneDefender[] = [];
  for (const d of defenders) {
    const resp = d.resp.get(target.cell) ?? 0;
    if (resp <= 0) continue;
    near.push(d);
    const share = attentionShare(d, target, all, ctx.balance, ctx.mods);
    const att = share + (1 - share) * patternMatch(d.player, d.slot, ctx);
    const part = resp * att * zoneQuality(d.player, d.slot, ctx);
    load += part;
    if (part > best) [best, primary] = [part, d];
  }
  return { load, near, primary };
}

export interface ZoneSepInput extends ResolveContext {
  readonly receiver: PlayerSnapshot;
  readonly receiverSlot: Slot;
  readonly route: Route;
  readonly load: number;
  readonly near: readonly { readonly player: PlayerSnapshot; readonly slot: Slot }[];
  /** Yards to the marker on a stick down (see `stickToGo`); undefined otherwise. */
  readonly toGo?: number;
}

/**
 * The yards to go when the defense plays the sticks (3rd/4th down from stick.minDown with at least
 * stick.minDistance to go, T1-24b), or undefined. @see docs/03 §6.5.6
 */
export function stickToGo(
  balance: ResolveContext['balance'],
  down: number,
  distance: number,
): number | undefined {
  const K = balance.stick;
  return down >= K.minDown && distance >= K.minDistance ? distance : undefined;
}

/**
 * Zone separation at the ready time: Z0 − Z1 × min(load, maxLoad), route running, awareness
 * against the nearby defenders' PRC (70 if none), the route's zone bonus, ADD_SEP, noise. On a
 * stick down, a route caught within stick.markerWindow yards of the marker loses stick.sepPenalty
 * (the zone sits at the sticks, T1-24b).
 * @see docs/03 §6.5.4, §6.5.6
 */
export function zoneSeparation(input: ZoneSepInput): RouteRun {
  const { route, balance } = input;
  if (route.class === 'SCREEN' || route.zoneBonus === null) {
    throw new Error(`${route.id} is a SCREEN route: no zone separation (docs/03 §6.10.2)`);
  }
  const Z = balance.zone;
  const w = effOf(input, input.receiver, input.receiverSlot, true);
  const rr = route.class === 'SHORT' ? 'SRR' : route.class === 'INTER' ? 'MRR' : 'DRR';
  const prc = input.near.length
    ? input.near.reduce((s, d) => s + effOf(input, d.player, d.slot, false)('PRC'), 0) /
      input.near.length
    : 70;
  let sep = Z.Z0 - Z.Z1 * Math.min(input.load, Z.maxLoad);
  sep += Z.k_rr * (w(rr) - 70);
  sep += Z.k_awr * (w('AWR') - prc);
  sep += route.zoneBonus;
  if (
    input.toGo !== undefined &&
    Math.abs(route.depth - input.toGo) <= balance.stick.markerWindow
  ) {
    sep -= balance.stick.sepPenalty;
  }
  sep += separationBonus(input.mods, input.receiver.id);
  for (const d of input.near) sep += separationBonus(input.mods, d.player.id);
  sep += input.rng.normal(0, balance.sep.sigma);
  return {
    receiverId: input.receiver.id,
    defenderId: null,
    routeId: route.id,
    readyTime: route.readyTime,
    sepReady: sep,
    drift: balance.sep.driftZone,
    driftCap: null,
    release: null,
  };
}
