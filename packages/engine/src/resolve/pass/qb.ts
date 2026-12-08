/**
 * The quarterback's dropback: reading the progression, and what he does when the pressure comes
 * (hurried throw, escape, throw-away, sack, strip). Returns the decision; the throw and catch
 * are T1-10, scramble yards T1-13.
 * @see docs/03_football_engine.md §6.6, §6.7
 */
import type { BalanceConfig, OffPlay, OffSlot, Route } from '@etoile/content';
import {
  activePolicies,
  addAbilityLogits,
  rerollMode,
  rollCheck,
  timeBonus,
} from '../../abilities/apply.ts';
import { FactorLog, Prob } from '../../prob/prob.ts';
import { clamp, logit } from '../../rng/dmath.ts';
import type { Rng } from '../../rng/index.ts';
import type { Down } from '../../state/game-state.ts';
import type { Lineup } from '../../team/lineup.ts';
import type { PlayerId, PlayerSnapshot, Slot } from '../../team/types.ts';
import type { CoveredRun } from './coverage.ts';
import { separationAt, type ResolveContext } from './man.ts';
import { effOf } from './rush.ts';

const BACKS: ReadonlySet<OffSlot> = new Set(['RB', 'FB']);

/** Seconds per read: readTimeBase − readTimeK × (RDP − center), plus READ_TIME abilities. @see §6.6 */
export function readTime(qb: PlayerSnapshot, ctx: ResolveContext): number {
  const Q = ctx.balance.qb;
  const rdp = effOf(ctx, qb, 'QB', true)('RDP');
  return (
    Q.readTimeBase -
    Q.readTimeK * (rdp - Q.readTimeCenter) +
    timeBonus(ctx.mods, 'READ_TIME', qb.id)
  );
}

/**
 * How early the quarterback can start reading a route before it breaks:
 * clamp(anticipationBase + anticipationK × (AWR − 70) + chemistry bonus, 0, anticipationMax).
 * @see §6.6 (T1-10b)
 */
export function anticipation(
  qb: PlayerSnapshot,
  receiverId: PlayerId,
  ctx: ResolveContext,
  bonus?: (receiverId: PlayerId) => number,
): number {
  const Q = ctx.balance.qb;
  const awr = effOf(ctx, qb, 'QB', true)('AWR');
  return clamp(
    Q.anticipationBase + Q.anticipationK * (awr - 70) + (bonus?.(receiverId) ?? 0),
    0,
    Q.anticipationMax,
  );
}

/** Edge rushers come from outside the tackles (§6.7 step 0, T1-10b). */
const isEdge = (slot: Slot) => /^(DE_|OLB_|CB)/.test(slot);

/** SD of the separation the quarterback sees: noiseBase + noiseK × (100 − (0.6 RDP + 0.4 AWR)). @see §6.6 */
export function perceptionNoise(qb: PlayerSnapshot, ctx: ResolveContext): number {
  const Q = ctx.balance.qb;
  const e = effOf(ctx, qb, 'QB', true);
  return Q.noiseBase + Q.noiseK * (100 - (0.6 * e('RDP') + 0.4 * e('AWR')));
}

export interface ThresholdInput {
  readonly route: Route;
  readonly slot: OffSlot;
  readonly isLast: boolean;
  readonly down: Down | number;
  /** Yards to go. */
  readonly distance: number;
  /** Game-plan aggression −1 … +1 (T1-17; 0 = standard). */
  readonly aggression: number;
  /** Gunslinger archetype (T2-02). */
  readonly gunslinger: boolean;
  readonly balance: BalanceConfig;
}

/**
 * Separation the quarterback wants before throwing. On 3rd and 4th down a route short of the
 * line waits (unless it is the last read); a check-down (a back's short route or CHECK) is
 * thrown with less. @see docs/03 §6.6
 */
export function throwThreshold(t: ThresholdInput): number {
  const Q = t.balance.qb;
  let thr = Q.thrBase - Q.aggressionK * t.aggression;
  if (t.gunslinger) thr -= Q.gunslingerBonus;
  if (t.down >= 3 && t.route.depth < t.distance && !t.isLast) thr += Q.thirdDownPenalty;
  const checkdown = t.route.id === 'CHECK' || (BACKS.has(t.slot) && t.route.class === 'SHORT');
  if (checkdown) thr -= Q.checkdownBonus;
  return thr;
}

export interface DropbackInput extends ResolveContext {
  readonly qb: PlayerSnapshot;
  readonly offense: Lineup;
  readonly defense: Lineup;
  readonly play: OffPlay;
  /** Route runners with their separation (T1-08). */
  readonly runs: readonly CoveredRun[];
  readonly routes: readonly Route[];
  /** From the rush (T1-06). */
  readonly rush: {
    readonly tPressure: number;
    readonly pressurer: PlayerId;
    readonly dropTime: number;
    /** Every rusher's arrival (to cap the time a pocket move buys by the next rusher). */
    readonly rushers?: readonly {
      readonly slot: Slot;
      readonly playerId: PlayerId;
      readonly arrival: number;
    }[];
  };
  readonly down: Down | number;
  readonly distance: number;
  readonly aggression?: number;
  readonly gunslinger?: boolean;
  /**
   * A screen first in the progression (§6.10.2, T1-11): thrown when it is ready; if the pressure
   * comes first, thrown hurried at that moment (after the drop).
   */
  readonly screen?: { readonly slot: OffSlot; readonly readyTime: number };
  /** Hot route read first (T1-16). */
  readonly hotRoute?: OffSlot;
  /** Extra anticipation per receiver, seconds (default 0; chemistry gives one, T2-09). */
  readonly anticipationBonus?: (receiverId: PlayerId) => number;
  /** QB–receiver chemistry 0–100 (docs/04 §11.1, T2-09): anticipation and less perception noise. */
  readonly chemistry?: (receiverId: PlayerId) => number;
  /** The pre-snap coverage read (§5.5, T2-16): right or not; none = no effect. */
  readonly coverageRead?: boolean;
  readonly flog?: FactorLog;
}

/** What the quarterback did (the pressure flags are for analysis: T1-10c). */
export type DropbackResult = DropbackPressure & DropbackAction;

export interface DropbackPressure {
  /** The pressure reached the hurry point at least once. */
  readonly pressured: boolean;
  /** A pocket move succeeded (§6.7 step 0). */
  readonly pocketMoved: boolean;
}

export type DropbackAction =
  | {
      readonly kind: 'THROW';
      readonly target: OffSlot;
      /** Seconds after the snap. */
      readonly t: number;
      /** Separation when the ball leaves. */
      readonly trueSep: number;
      /** What the quarterback saw (null on the run: he throws to whoever is open). */
      readonly seenSep: number | null;
      readonly hurried: boolean;
      readonly onRun: boolean;
    }
  /** The screen is thrown (no separation: blockers vs nearby defenders, §6.10.2). */
  | {
      readonly kind: 'SCREEN';
      readonly target: OffSlot;
      readonly t: number;
      /** Thrown early because the pressure came first (accuracy penalty, §6.8.3). */
      readonly hurried: boolean;
    }
  | { readonly kind: 'THROW_AWAY'; readonly t: number }
  /** Not brought down: thrown while being hit, incomplete (a QB hit). */
  | { readonly kind: 'HIT_THROW'; readonly t: number }
  | {
      readonly kind: 'SACK';
      readonly t: number;
      /** Whole yards, negative. */
      readonly yards: number;
      readonly strip: boolean;
      readonly defenseRecovers: boolean;
    }
  | { readonly kind: 'SCRAMBLE'; readonly t: number; readonly extra: number };

interface Read {
  readonly run: CoveredRun;
  readonly route: Route;
  readonly thr: number;
}

/** The read order: the hot route first, then the progression, only players running a route. */
function readOrder(input: DropbackInput): Read[] {
  const bySlot = new Map(input.runs.map((r) => [r.slot, r]));
  const routeById = new Map(input.routes.map((r) => [r.id, r]));
  const slots = [...(input.hotRoute ? [input.hotRoute] : []), ...(input.play.progression ?? [])];
  const order = [...new Set(slots)].filter((s) => bySlot.has(s));
  return order.map((slot, i) => {
    const run = bySlot.get(slot)!;
    const route = routeById.get(run.routeId);
    if (!route) throw new Error(`unknown route ${run.routeId}`);
    const thr = throwThreshold({
      route,
      slot,
      isLast: i === order.length - 1,
      down: input.down,
      distance: input.distance,
      aggression: input.aggression ?? 0,
      // SET_POLICY GUNSLINGER (QB_GUNSLINGER, T2-06) works like the plan's gunslinger.
      gunslinger: (input.gunslinger ?? false) || activePolicies(input.mods).includes('GUNSLINGER'),
      balance: input.balance,
    });
    return { run, route, thr };
  });
}

function slotOf(lineupOf: Lineup, id: PlayerId): Slot {
  const entry = Object.entries(lineupOf).find(([, p]) => p?.id === id);
  if (!entry) throw new Error(`${id} is not on the field`);
  return entry[0] as Slot;
}

/**
 * Pressure has come at `t` (§6.7): a) hurried throw to the best receiver seen if nearly open;
 * b) escape → throw on the run to the most open receiver (scramble drill) or scramble;
 * c) throw-away; d) sack, with a strip check.
 */
function onPressure(
  input: DropbackInput,
  t: number,
  best: { read: Read; seen: number } | null,
  reads: Read[],
): DropbackAction {
  const { balance, rng, qb, mods } = input;
  const Q = balance.qb;
  if (best && best.seen >= best.read.thr - Q.pressureThrowSlack) {
    const trueSep = separationAt(best.read.run, t);
    return {
      kind: 'THROW',
      target: best.read.run.slot,
      t,
      trueSep,
      seenSep: best.seen,
      hurried: true,
      onRun: false,
    };
  }

  const pressurer = input.defense[slotOf(input.defense, input.rush.pressurer)]!;
  const q = effOf(input, qb, 'QB', true);
  const d = effOf(input, pressurer, slotOf(input.defense, pressurer.id), false);
  const mobility = 0.35 * q('SPD') + 0.25 * q('AGI') + 0.2 * q('ACC') + 0.2 * q('ELU');
  const pursuit = 0.5 * d('PUR') + 0.3 * d('SPD') + 0.2 * d('TAK');
  const E = balance.escape;
  let esc = Prob.logit('escape', E.base)
    .add('escape.mobility', E.k_mob * (mobility - pursuit))
    .add('escape.pocket', E.k_pkt * (q('PKT') - 70));
  esc = addAbilityLogits(esc, mods, 'escape', balance);
  if (input.flog) esc.record(input.flog);
  if (rng.next() < esc.value) {
    const extra = rng.uniform(E.extraMin, E.extraMax);
    const tEnd = t + extra;
    let open: { read: Read; sep: number } | null = null;
    for (const r of reads) {
      const sep = separationAt(r.run, t) + balance.sep.driftScramble * extra; // coverage breaks down
      if (sep >= r.thr && (!open || sep > open.sep)) open = { read: r, sep };
    }
    if (open)
      return {
        kind: 'THROW',
        target: open.read.run.slot,
        t: tEnd,
        trueSep: open.sep,
        seenSep: null,
        hurried: false,
        onRun: true,
      };
    return { kind: 'SCRAMBLE', t, extra };
  }

  const T = balance.throwAway;
  const p = clamp(((q('DEC') - T.center) / 100) * T.k, T.min, T.max);
  const away = Prob.logit('throwAway', 0).add('throwAway.decision', logit(p));
  if (input.flog) away.record(input.flog);
  if (rng.next() < away.value) return { kind: 'THROW_AWAY', t };

  // d) Finishing the sack (T1-10b): can the rusher bring the quarterback down?
  const SK = balance.sack;
  let finish = Prob.logit('sackFinish', SK.finishBase).add(
    'sackFinish.matchup',
    SK.finishK * (d('TAK') - (0.5 * q('STR') + 0.5 * q('ELU'))),
  );
  const pair = [pressurer.id, qb.id];
  finish = addAbilityLogits(finish, mods, 'sackFinish', balance, pair);
  if (input.flog) finish.record(input.flog);
  if (rng.next() >= finish.value) return { kind: 'HIT_THROW', t };

  const S = balance.sack;
  const yards = Math.round(clamp(rng.normal(S.mean, S.sd), S.min, S.max));
  const ST = balance.strip;
  let strip = Prob.logit('strip', ST.base)
    .add('strip.hit', ST.k_hit * (d('HIT') - 70))
    .add('strip.carry', -ST.k_car * (q('CAR') - 70));
  strip = addAbilityLogits(strip, mods, 'strip', balance, pair);
  if (input.flog) strip.record(input.flog);
  const stripped = rollCheck(rng, strip.value, rerollMode(mods, 'strip', pair));
  const defenseRecovers = stripped && rng.next() < ST.defenseRecovery;
  return { kind: 'SACK', t, yards, strip: stripped, defenseRecovers };
}

/**
 * The reads still ahead that are past their break at `t` (minus anticipation): the most open one
 * as the quarterback sees it (perception noise `sigma`, one draw per ready read), or none.
 * @see docs/03 §6.7
 */
function scanAhead(
  ahead: readonly Read[],
  t: number,
  earlyOf: (read: Read) => number,
  sigma: number,
  rng: Rng,
): { read: Read; seen: number } | null {
  let out: { read: Read; seen: number } | null = null;
  for (const read of ahead) {
    if (read.run.readyTime - earlyOf(read) > t) continue;
    const seen = separationAt(read.run, Math.max(t, read.run.readyTime)) + rng.normal(0, sigma);
    if (!out || seen - read.thr > out.seen - out.read.thr) out = { read, seen };
  }
  return out;
}

/**
 * One dropback. Random draws: perception noise per read, then (under pressure) escape, extra
 * time, throw-away, sack yards, strip, recovery. With nobody open the quarterback holds the ball
 * until the pressure comes. @see docs/03 §6.6, §6.7
 */
export function resolveDropback(input: DropbackInput): DropbackResult {
  const { qb, rng, balance, mods } = input;
  const hurryWindow = balance.qb.hurryWindow + timeBonus(mods, 'HURRY_WINDOW', qb.id);
  let tPressure = input.rush.tPressure;
  const hurryAt = () => tPressure - hurryWindow;
  // The pre-snap read carries into the reads (§5.5, T2-16).
  const S = balance.presnap;
  const known = input.coverageRead;
  const rt =
    readTime(qb, input) + (known === undefined ? 0 : known ? S.knownReadTime : S.unknownReadTime);
  const sigma =
    perceptionNoise(qb, input) * (known === undefined ? 1 : known ? S.knownNoise : S.unknownNoise);
  const reads = readOrder(input);
  let moved = false;
  let pressured = false;
  let pocketMoved = false;
  const done = (a: DropbackAction): DropbackResult => ({ ...a, pressured, pocketMoved });

  /** The first time the pressure comes, try to move in the pocket (once per play). */
  const pocketMove = (): boolean => {
    if (moved) return false;
    moved = true;
    pressured = true;
    const P = balance.pocket;
    const pressurerSlot =
      input.rush.rushers?.find((r) => r.playerId === input.rush.pressurer)?.slot ??
      slotOf(input.defense, input.rush.pressurer);
    const edge = isEdge(pressurerSlot);
    const pkt = effOf(input, qb, 'QB', true)('PKT');
    let prob = Prob.logit('pocketMove', edge ? P.edgeBase : P.insideBase).add(
      'pocketMove.pocket',
      P.k_pkt * (pkt - 70),
    );
    prob = addAbilityLogits(prob, mods, 'pocketMove', balance);
    if (input.flog) prob.record(input.flog);
    if (rng.next() >= prob.value) return false;
    // The next rusher still comes: never later than the second arrival (with the same pocket offset).
    const arrivals = (input.rush.rushers ?? []).map((r) => r.arrival).sort((a, b) => a - b);
    const offset = arrivals.length ? input.rush.tPressure - arrivals[0]! : 0;
    const next = arrivals.length > 1 ? arrivals[1]! + offset : Infinity;
    tPressure = Math.min(tPressure + (edge ? P.edgeGain : P.insideGain), next);
    pocketMoved = true;
    return true;
  };

  let t = input.rush.dropTime;
  let best: { read: Read; seen: number } | null = null;
  if (input.screen) {
    // The screen is the play's built-in answer to pressure (like a hot route): if the pressure
    // comes before it is ready, it is thrown hurried at that moment, once the drop is done.
    const ready = Math.max(t, input.screen.readyTime);
    const screen = input.screen.slot;
    if (ready < hurryAt())
      return done({ kind: 'SCREEN', target: screen, t: ready, hurried: false });
    pressured = true;
    if (hurryAt() >= t)
      return done({ kind: 'SCREEN', target: screen, t: hurryAt(), hurried: true });
    return done(onPressure(input, t, null, reads));
  }
  const K = input.balance.chemistry;
  // Chemistry centred on balance.chemistry.center (T2-15); a team without a record: none.
  const devOf = (read: Read) =>
    input.chemistry ? input.chemistry(read.run.receiverId) - K.center : 0;
  const earlyOf = (read: Read) => {
    const dev = devOf(read);
    const bonus = (rid: PlayerId) =>
      (input.anticipationBonus?.(rid) ?? 0) + clamp(K.readyK * dev, -K.readyMax, K.readyMax);
    return anticipation(
      qb,
      read.run.receiverId,
      input,
      input.chemistry ? bonus : input.anticipationBonus,
    );
  };
  for (const [i, read] of reads.entries()) {
    const dev = devOf(read);
    const before = t;
    t = Math.max(t, read.run.readyTime - earlyOf(read));
    if (t >= hurryAt() && !(pocketMove() && t < hurryAt())) {
      pressured = true;
      // The pressure comes while he waits for a read (T20-05): he scans this read and the ones
      // still ahead for one already past its break and open (qb.scanSlack), and dumps it off
      // hurried; otherwise as before (§6.7).
      const tScan = Math.max(before, hurryAt());
      const scan = scanAhead(reads.slice(i), tScan, earlyOf, sigma * balance.qb.scanNoise, rng);
      if (scan && scan.seen >= scan.read.thr - balance.qb.scanSlack) {
        return done({
          kind: 'THROW',
          target: scan.read.run.slot,
          t: tScan,
          trueSep: separationAt(scan.read.run, tScan),
          seenSep: scan.seen,
          hurried: true,
          onRun: false,
        });
      }
      return done(onPressure(input, t, best, reads));
    }
    // The ball arrives when the receiver breaks: separation at the ready time at the earliest.
    const trueSep = separationAt(read.run, Math.max(t, read.run.readyTime));
    // Chemistry: the quarterback reads a receiver he knows more sharply (× (1 − (chem − center) /
    // noiseDiv)), one he hardly knows less so.
    const seen = trueSep + rng.normal(0, sigma * (1 - dev / K.noiseDiv));
    if (seen >= read.thr) {
      return done({
        kind: 'THROW',
        target: read.run.slot,
        t,
        trueSep,
        seenSep: seen,
        hurried: false,
        onRun: false,
      });
    }
    if (!best || seen > best.seen) best = { read, seen };
    t += rt;
  }
  // Nobody open: hold the ball until the pressure comes (a pocket move can delay it once).
  if (t < hurryAt()) t = hurryAt();
  if (pocketMove()) t = Math.max(t, hurryAt());
  pressured = true;
  return done(onPressure(input, t, best, reads));
}
