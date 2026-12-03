/**
 * Man coverage: who covers whom, the release at the line, separation when the route is ready
 * to be thrown, and how it changes over time. Zone separation is T1-08.
 * @see docs/03_football_engine.md §6.1, §6.3, §6.4
 */
import type {
  Alignment,
  BalanceConfig,
  DefCall,
  DefSlot,
  OffPlay,
  OffSlot,
  Route,
} from '@etoile/content';
import { addAbilityLogits, rerollMode, rollCheck, separationBonus } from '../../abilities/apply.ts';
import { FactorLog, Prob } from '../../prob/prob.ts';
import { clamp } from '../../rng/dmath.ts';
import { SLOT_POSITION, type PlayerId, type PlayerSnapshot, type Slot } from '../../team/types.ts';
import { effOf, type RushContext } from './rush.ts';

/** Same context as the rush: balance, rng, situation and the active ability modifiers. */
export type ResolveContext = RushContext;

const SLOT_ORDER = Object.keys(SLOT_POSITION) as Slot[];
const NOT_RECEIVERS: ReadonlySet<Slot> = new Set(['QB', 'LT', 'LG', 'C', 'RG', 'RT']);

/**
 * Players who run their route on this snap, in slot order: every route except a check-release
 * against a blitz (that player stays in to block, docs/03 §6.2.1).
 */
export function routeRunners(play: OffPlay, call: DefCall): OffSlot[] {
  const blitz = call.blitz !== undefined;
  return SLOT_ORDER.filter((s): s is OffSlot => {
    const r = play.routes?.[s as OffSlot];
    return !NOT_RECEIVERS.has(s) && r !== undefined && !(r.blitzCheck && blitz);
  });
}

export interface ManPair {
  readonly defender: DefSlot;
  readonly receiver: OffSlot;
  readonly press: boolean;
}

export interface ManMatch {
  /** In matching order. */
  readonly pairs: readonly ManPair[];
  /** Route runners nobody is on in man (a zone defender may still be near: T1-08). */
  readonly uncovered: readonly OffSlot[];
  /** Man defenders without a receiver. */
  readonly spare: readonly DefSlot[];
}

type Target = {
  readonly kind: 'OUTSIDE' | 'SLOT' | 'TE' | 'BACK';
  readonly side?: 'L' | 'R' | undefined;
};

/** Alignments a man target looks for, best first. */
function wanted(t: Target): readonly Alignment[] {
  switch (t.kind) {
    case 'OUTSIDE':
      return t.side === 'L' ? ['WL'] : t.side === 'R' ? ['WR'] : ['WL', 'WR'];
    case 'SLOT':
      return t.side === 'L' ? ['SL', 'MD'] : t.side === 'R' ? ['SR', 'MD'] : ['SL', 'SR', 'MD'];
    case 'TE':
      return t.side === 'L'
        ? ['INLINE_L']
        : t.side === 'R'
          ? ['INLINE_R']
          : ['INLINE_L', 'INLINE_R'];
    case 'BACK':
      return ['BF'];
  }
}

/**
 * Matches man defenders to route runners by alignment: a defender given a particular receiver
 * (the CB shadow) first, then defenders with a side, then the others (slot order); then leftover
 * defenders take leftover receivers in order.
 * @see docs/03 §6.4
 */
export function matchMan(input: {
  readonly alignment: Readonly<Partial<Record<OffSlot, Alignment>>>;
  readonly play: OffPlay;
  readonly call: DefCall;
}): ManMatch {
  const { alignment, play, call } = input;
  const receivers = routeRunners(play, call);
  const men = SLOT_ORDER.filter(
    (s): s is DefSlot => call.assignments[s as DefSlot]?.role === 'MAN',
  );
  const target = (d: DefSlot) => call.assignments[d]!.manTarget;
  const taken = new Set<OffSlot>();
  const pairs: ManPair[] = [];
  const press = (d: DefSlot) => call.assignments[d]!.press === true;
  // A particular receiver (the CB shadow, T3-08a) comes before everything else.
  for (const d of men) {
    const r = target(d)?.receiver;
    if (r !== undefined && receivers.includes(r) && !taken.has(r)) {
      taken.add(r);
      pairs.push({ defender: d, receiver: r, press: press(d) });
    }
  }
  const paired = new Set(pairs.map((p) => p.defender));
  const free = men.filter((d) => !paired.has(d));
  const sided = free.filter((d) => target(d)?.side !== undefined);
  const unsided = free.filter((d) => target(d)?.side === undefined);

  const unmatched: DefSlot[] = [];
  for (const d of [...sided, ...unsided]) {
    let pick: OffSlot | undefined;
    for (const a of wanted(target(d)!)) {
      pick = receivers.find((r) => !taken.has(r) && alignment[r] === a);
      if (pick) break;
    }
    if (pick) {
      taken.add(pick);
      pairs.push({ defender: d, receiver: pick, press: press(d) });
    } else unmatched.push(d);
  }

  const spare: DefSlot[] = [];
  for (const d of SLOT_ORDER.filter((s): s is DefSlot => unmatched.includes(s as DefSlot))) {
    const pick = receivers.find((r) => !taken.has(r));
    if (pick) {
      taken.add(pick);
      pairs.push({ defender: d, receiver: pick, press: press(d) });
    } else spare.push(d);
  }
  return { pairs, uncovered: receivers.filter((r) => !taken.has(r)), spare };
}

/**
 * Press at the line: P(win) = sigmoid(release.base + release.k * (RLS - PRS)), with RELEASE
 * abilities (ADD_LOGIT on `release`). @see docs/03 §6.3
 */
export function releaseCheck(
  receiver: PlayerSnapshot,
  receiverSlot: Slot,
  defender: PlayerSnapshot,
  defenderSlot: Slot,
  ctx: ResolveContext & { readonly flog?: FactorLog },
): { readonly win: boolean; readonly prob: Prob } {
  const B = ctx.balance.release;
  const r = effOf(ctx, receiver, receiverSlot, true);
  const d = effOf(ctx, defender, defenderSlot, false);
  let prob = Prob.logit('release', B.base).add('release.matchup', B.k * (r('RLS') - d('PRS')));
  const pair = [receiver.id, defender.id];
  prob = addAbilityLogits(prob, ctx.mods, 'release', ctx.balance, pair);
  if (ctx.flog) prob.record(ctx.flog);
  return { win: rollCheck(ctx.rng, prob.value, rerollMode(ctx.mods, 'release', pair)), prob };
}

/** Deep help from a zone defender over the top (DEEP routes) or a robber (INTER routes). */
export interface Help {
  readonly kind: 'DEEP' | 'ROBBER';
  /** The helper's responsibility for the catch cell, 0–1 (docs/03 §6.5.1; computed in T1-08). */
  readonly resp: number;
  /** The helper's zone quality (docs/03 §6.5.3). */
  readonly zoneQuality: number;
}

export interface ManSepInput extends ResolveContext {
  readonly receiver: PlayerSnapshot;
  readonly receiverSlot: Slot;
  readonly defender: PlayerSnapshot;
  readonly defenderSlot: Slot;
  readonly route: Route;
  readonly press: boolean;
  /** The play is a rub concept (two or more rub routes). */
  readonly rub: boolean;
  readonly help?: Help;
  readonly flog?: FactorLog;
}

/** One receiver's route against coverage: separation at the ready time and its change over time. */
export interface RouteRun {
  readonly receiverId: PlayerId;
  /** The man defender (null when nobody covers him in man). */
  readonly defenderId: PlayerId | null;
  readonly routeId: string;
  /** Seconds from the snap until the route can be thrown to. */
  readonly readyTime: number;
  /** Yards of separation at the ready time. */
  readonly sepReady: number;
  /** Yards per second after the ready time. */
  readonly drift: number;
  /** Most the drift can add or take away in total (deep routes), or null. */
  readonly driftCap: number | null;
  readonly release: 'WIN' | 'LOSS' | null;
}

/** The play has a rub concept: two or more rub routes (mesh). @see docs/03 §6.4 */
export function hasRub(play: OffPlay, routes: readonly Route[]): boolean {
  const byId = new Map(routes.map((r) => [r.id, r]));
  return Object.values(play.routes ?? {}).filter((a) => byId.get(a.route)?.isRub).length >= 2;
}

/**
 * Man separation when the route is ready. Random draws: the release (press only), then the
 * separation noise. @see docs/03 §6.4
 */
export function manSeparation(input: ManSepInput): RouteRun {
  const { route, balance, rng } = input;
  if (route.class === 'SCREEN' || route.baseMan === null) {
    throw new Error(`${route.id} is a SCREEN route: no man separation (docs/03 §6.10.2)`);
  }
  const M = balance.man;
  const S = balance.sep;
  const w = effOf(input, input.receiver, input.receiverSlot, true);
  const d = effOf(input, input.defender, input.defenderSlot, false);
  const deep = route.class === 'DEEP';

  let sep = route.baseMan;
  const routeRunning = route.class === 'SHORT' ? 'SRR' : route.class === 'INTER' ? 'MRR' : 'DRR';
  sep += M.k_rr * (w(routeRunning) - d('MCV'));
  if (deep) sep += M.k_spd * (w('SPD') - d('SPD'));
  else sep += M.k_quick * ((w('ACC') + w('AGI')) / 2 - (d('ACC') + d('AGI')) / 2);

  let readyTime = route.readyTime;
  let release: RouteRun['release'] = null;
  if (input.press) {
    const R = balance.release;
    const won = releaseCheck(
      input.receiver,
      input.receiverSlot,
      input.defender,
      input.defenderSlot,
      input,
    ).win;
    release = won ? 'WIN' : 'LOSS';
    sep += won ? R.winBonus : -R.lossPenalty;
    if (!won) readyTime += R.lossDelay;
  } else if (route.class === 'SHORT') {
    sep += balance.release.offCushionShort;
  }

  if (route.isRub && input.rub) sep += M.rubBonus;
  const help = input.help;
  if (help && help.kind === 'DEEP' && deep) sep -= M.deepHelp * help.resp * help.zoneQuality;
  if (help && help.kind === 'ROBBER' && route.class === 'INTER')
    sep -= M.robberHelp * help.resp * help.zoneQuality;
  sep +=
    separationBonus(input.mods, input.receiver.id) + separationBonus(input.mods, input.defender.id);
  sep += rng.normal(0, S.sigma);

  const drift = deep ? S.driftDeepK * (w('SPD') - d('SPD')) : S.driftShortMan;
  return {
    receiverId: input.receiver.id,
    defenderId: input.defender.id,
    routeId: route.id,
    readyTime,
    sepReady: sep,
    drift,
    driftCap: deep ? S.driftDeepCap : null,
    release,
  };
}

/** A route nobody covers in man: wide open (`man.uncovered`), no drift. */
export function uncoveredRun(
  receiver: PlayerSnapshot,
  route: Route,
  balance: BalanceConfig,
): RouteRun {
  return {
    receiverId: receiver.id,
    defenderId: null,
    routeId: route.id,
    readyTime: route.readyTime,
    sepReady: balance.man.uncovered,
    drift: 0,
    driftCap: null,
    release: null,
  };
}

/** Separation at `t` seconds after the snap (the ready-time value before the route is ready). */
export function separationAt(run: RouteRun, t: number): number {
  const dt = Math.max(0, t - run.readyTime);
  const change = run.drift * dt;
  return (
    run.sepReady + (run.driftCap === null ? change : clamp(change, -run.driftCap, run.driftCap))
  );
}
