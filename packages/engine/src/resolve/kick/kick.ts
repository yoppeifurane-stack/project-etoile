/**
 * Special teams: kickoffs (landing zone or deep), onside kicks, free kicks after a safety,
 * punts (with pins, fair catches, returns, muffs and blocks), field goals and PAT kicks.
 * Who decides to kick what is the coach (coach/management.ts, T1-19).
 * @see docs/03_football_engine.md §8
 */
import type { BalanceConfig, RuleSet } from '@etoile/content';
import {
  addAbilityLogits,
  collectModifiers,
  rerollMode,
  rollCheck,
} from '../../abilities/apply.ts';
import { NO_ABILITIES, type HookId, type ModifierProvider } from '../../abilities/hooks.ts';
import { isClutch } from '../../effective/eff.ts';
import { FactorLog, Prob } from '../../prob/prob.ts';
import { clamp, logit } from '../../rng/dmath.ts';
import type { Rng } from '../../rng/index.ts';
import { GOAL10, TENTHS, type GameState } from '../../state/game-state.ts';
import type { PlayOutcome } from '../../state/outcome.ts';
import { lineup } from '../../team/lineup.ts';
import type { PlayerId, PlayerSnapshot, Slot, TeamSnapshot } from '../../team/types.ts';
import type { ResolveContext } from '../pass/man.ts';
import { effOf, type RushSituation } from '../pass/rush.ts';

export interface KickInput {
  /** The kicking team (has the ball at the snap or kick). */
  readonly kicking: TeamSnapshot;
  readonly receiving: TeamSnapshot;
  readonly state: GameState;
  readonly balance: BalanceConfig;
  readonly rules: RuleSet;
  readonly rng: Rng;
  /** offenseHome: the kicking team is at home. */
  readonly situation: RushSituation;
  readonly abilities?: ModifierProvider;
  readonly flog?: FactorLog;
}

export type KickResultType =
  | 'KICK_TOUCHBACK'
  | 'KICK_SHORT'
  | 'KICK_RETURN'
  | 'ONSIDE_RECOVERED'
  | 'ONSIDE_FAILED'
  | 'PUNT'
  | 'PUNT_TOUCHBACK'
  | 'PUNT_MUFF'
  | 'PUNT_BLOCKED'
  | 'FG_GOOD'
  | 'FG_MISS'
  | 'PAT_GOOD'
  | 'PAT_MISS';

/** Kick analysis for statistics and calibration (T1-14). */
export interface KickAnalysis {
  /** Punt distance from the line of scrimmage to the landing spot (yards). */
  readonly gross?: number;
  /** Punt: gross − return (a touchback counts as landing on the 20). */
  readonly net?: number;
  /** Kickoffs and free kicks: the receiving team's starting yard line. */
  readonly start?: number;
  readonly returnYards?: number;
  readonly fairCatch?: boolean;
  /** Punt downed or out of bounds (no return). */
  readonly downed?: boolean;
  readonly pinned?: boolean;
  readonly blocked?: boolean;
  readonly returnTd?: boolean;
  /** Field goals and PATs: kick distance. */
  readonly distance?: number;
}

export interface KickResult {
  readonly outcome: PlayOutcome;
  readonly type: KickResultType;
  /** For the record: the kickoff start spot, else 0. */
  readonly yards: number;
  readonly kick: KickAnalysis;
}

const COVER_POSITIONS: ReadonlySet<string> = new Set(['OLB', 'ILB', 'S', 'CB', 'WR']);

/** Context and hook collection for one kick. */
function setup(input: KickInput) {
  const provider = input.abilities ?? NO_ABILITIES;
  // Only the kickers' (KICK) and the returners' (RETURN) abilities take part (T2-04).
  const first = (t: TeamSnapshot, slots: readonly Slot[]) =>
    slots.map((s) => t.depth[s]?.[0]).filter((x): x is PlayerId => x !== undefined);
  const involved: Partial<Record<HookId, PlayerId[]>> = {
    KICK: first(input.kicking, ['K', 'P']),
    RETURN: first(input.receiving, ['KR', 'PR']),
  };
  const energy = input.situation.energy;
  const collect = (...hooks: HookId[]) =>
    hooks.flatMap((hook) =>
      collectModifiers(
        provider,
        {
          hook,
          state: input.state,
          involved: involved[hook] ?? [],
          ...(energy ? { energy } : {}),
        },
        input.rng,
      ),
    );
  const base = {
    balance: input.balance,
    rng: input.rng,
    situation: input.situation,
    ...(input.flog ? { flog: input.flog } : {}),
  };
  return { collect, base };
}

const only = (team: TeamSnapshot, slot: Slot): PlayerSnapshot => lineup(team, [slot])[slot]!;

/**
 * The cover unit's rating: the 10 best of LB / S / CB / WR by 0.5 TAK + 0.3 SPD + 0.2 PUR,
 * backups (nobody's first choice at any slot) first. @see docs/03 §8.1
 */
export function coverRating(team: TeamSnapshot, ctx: ResolveContext, offense = true): number {
  const starters = new Set(Object.values(team.depth).map((ids) => ids[0]));
  // Slot KR has no position, so no position-fit penalty for coverage players.
  const cov = (p: PlayerSnapshot) => {
    const e = effOf(ctx, p, 'KR', offense);
    return 0.5 * e('TAK') + 0.3 * e('SPD') + 0.2 * e('PUR');
  };
  const unit = team.players
    .filter((p) => COVER_POSITIONS.has(p.position))
    .map((p) => ({ backup: !starters.has(p.id), r: cov(p), id: p.id }))
    .sort((a, b) => Number(b.backup) - Number(a.backup) || b.r - a.r || (a.id < b.id ? -1 : 1))
    .slice(0, 10);
  return unit.reduce((t, x) => t + x.r, 0) / unit.length;
}

/** The returner's rating: 0.4 SPD + 0.3 ELU + 0.3 BCV. @see docs/03 §8.1 */
function returnRating(p: PlayerSnapshot, slot: Slot, ctx: ResolveContext): number {
  const e = effOf(ctx, p, slot, false);
  return 0.4 * e('SPD') + 0.3 * e('ELU') + 0.3 * e('BCV');
}

const prob = (
  check: string,
  base: number,
  factors: readonly [string, number][],
  ctx: ResolveContext & { flog?: FactorLog },
) => {
  let p = Prob.logit(check, base);
  for (const [k, v] of factors) p = p.add(k, v);
  p = addAbilityLogits(p, ctx.mods, check, ctx.balance);
  if (ctx.flog) p.record(ctx.flog);
  return p.value;
};

/** A kick return of a ball caught at `caught` (receiving frame, yards from the own goal line). */
function kickReturn(input: KickInput, caught: number, kind: 'KR' | 'PR'): KickResult {
  const { balance, rng } = input;
  const K = balance.kickoff;
  const { collect, base } = setup(input);
  const ctx = { ...base, mods: collect('RETURN') };
  const r = only(input.receiving, kind);
  let ret = rng.normal(
    K.returnMean + K.returnK * (returnRating(r, kind, ctx) - coverRating(input.kicking, ctx)),
    K.returnSd,
  );
  if (rng.chance(K.breakaway)) ret += rng.exponential(K.breakawayMean);
  ret = Math.max(0, ret);
  const end = Math.min(caught + ret, 100);
  const end10 = Math.round(end * TENTHS);
  const seconds = rng.int(balance.playTime.kickReturn.min, balance.playTime.kickReturn.max);
  return {
    outcome: { type: 'KICKOFF', result: 'RETURN', end10, seconds },
    type: 'KICK_RETURN',
    yards: Math.round(end),
    kick: { start: end, returnYards: ret, ...(end10 >= GOAL10 ? { returnTd: true } : {}) },
  };
}

/**
 * Kickoff (§8.1). LANDING: short of the landing zone (clamp(shortBase − shortK (KAC − 70))) →
 * the `rules.kickoff.shortSpot`; else caught at N(catchMean, catchSd) in 0 … catchMax and
 * returned (returnMean + returnK (RET − COV), sd returnSd; breakaway Exp(breakawayMean)).
 * DEEP: reaches the end zone with deepBase + deepK (KPW − 70) → touchback, else as LANDING.
 */
export function resolveKickoff(
  input: KickInput & { readonly strategy: 'LANDING' | 'DEEP' },
): KickResult {
  const { balance, rng, rules } = input;
  const K = balance.kickoff;
  const { collect, base } = setup(input);
  const ctx = { ...base, mods: collect('KICK') };
  const kicker = only(input.kicking, 'K');
  const e = effOf(ctx, kicker, 'K', true);
  if (input.strategy === 'DEEP') {
    const reach = prob(
      'kickoffDeep',
      K.deepBase,
      [['kickoffDeep.power', K.deepK * (e('KPW') - 70)]],
      ctx,
    );
    if (rng.next() < reach)
      return {
        outcome: { type: 'KICKOFF', result: 'TOUCHBACK' },
        type: 'KICK_TOUCHBACK',
        yards: 0,
        kick: { start: rules.kickoff.touchbackSpot },
      };
  } else {
    const p = clamp(K.shortBase - K.shortK * (e('KAC') - 70), K.shortMin, K.shortMax);
    const short = prob('kickoffShort', 0, [['kickoffShort.accuracy', logit(p)]], ctx);
    if (rng.next() < short)
      return {
        outcome: { type: 'KICKOFF', result: 'SHORT' },
        type: 'KICK_SHORT',
        yards: 0,
        kick: { start: rules.kickoff.shortSpot },
      };
  }
  const caught = clamp(rng.normal(K.catchMean, K.catchSd), 0, K.catchMax);
  return kickReturn(input, caught, 'KR');
}

/**
 * Declared onside kick (§8.5): onside.base + onside.k (KAC − 70). Recovered 10 yards past the
 * kickoff spot (kicking frame), else the receiving team takes over there.
 */
export function resolveOnside(input: KickInput): KickResult {
  const { balance, rng, rules } = input;
  const { collect, base } = setup(input);
  const ctx = { ...base, mods: collect('KICK') };
  const e = effOf(ctx, only(input.kicking, 'K'), 'K', true);
  const p = prob(
    'onside',
    balance.onside.base,
    [['onside.accuracy', balance.onside.k * (e('KAC') - 70)]],
    ctx,
  );
  const spot = rules.kickoff.spot + 10;
  const seconds = balance.playTime.onside;
  if (rng.next() < p)
    return {
      outcome: { type: 'KICKOFF', result: 'ONSIDE_RECOVERED', end10: spot * TENTHS, seconds },
      type: 'ONSIDE_RECOVERED',
      yards: 0,
      kick: { start: 100 - spot },
    };
  return {
    outcome: { type: 'KICKOFF', result: 'RETURN', end10: (100 - spot) * TENTHS, seconds },
    type: 'ONSIDE_FAILED',
    yards: 0,
    kick: { start: 100 - spot },
  };
}

interface Flight {
  /** Landing spot, kicking frame (yards); ≥ 100 is the end zone. */
  readonly land: number;
  readonly gross: number;
  readonly hang: number;
  readonly pinned: boolean;
}

/** The punt in the air: gross N(grossBase + grossK (KPW − 70), sigma), hang time, pins. */
function puntFlight(input: KickInput, ctx: ResolveContext, allowPin: boolean): Flight {
  const { balance, rng } = input;
  const P = balance.punt;
  const e = effOf(ctx, only(input.kicking, 'P'), 'P', true);
  const from = input.state.ballOn10 / TENTHS;
  const gross0 = rng.normal(P.grossBase + P.grossK * (e('KPW') - 70), P.sigma);
  const hang = P.hangBase + P.hangK * (e('KPW') - 70) + rng.normal(0, P.hangSd);
  const pinned = allowPin && from >= P.pinFrom;
  const dist = pinned
    ? 100 -
      from -
      P.pinShort +
      rng.normal(0, Math.max(0.5, P.pinSdBase - P.pinSdK * (e('KAC') - 70)))
    : gross0;
  return { land: from + dist, gross: dist, hang, pinned };
}

/**
 * After the punt lands short of the end zone: muff, fair catch, downed / out of bounds
 * (`punt.noReturn`), or a return (§8.2). `end` is in
 * the kicking frame.
 */
function puntLanding(input: KickInput, f: Flight, ctx: ResolveContext & { flog?: FactorLog }) {
  const { balance, rng } = input;
  const P = balance.punt;
  if (rng.chance(P.muff)) return { kind: 'MUFF' as const, end: f.land };
  const pFair = clamp(
    P.fairBase + P.fairHangK * (f.hang - P.hangBase) + (f.pinned ? P.fairPinned : 0),
    0.001,
    0.999,
  );
  const fair = prob('puntFairCatch', 0, [['puntFairCatch.hangTime', logit(pFair)]], ctx);
  if (rng.next() < fair) return { kind: 'FAIR' as const, end: f.land };
  // Downed or out of bounds: no return (T1-14).
  if (rng.chance(P.noReturn)) return { kind: 'DOWNED' as const, end: f.land };
  const r = only(input.receiving, 'PR');
  let ret = rng.normal(
    P.returnBase +
      P.returnK * (returnRating(r, 'PR', ctx) - coverRating(input.kicking, ctx)) -
      P.returnHangK * (f.hang - P.hangBase),
    P.returnSd,
  );
  if (rng.chance(P.breakaway)) ret += rng.exponential(P.breakawayMean);
  ret = Math.max(0, ret);
  return { kind: 'RETURN' as const, end: f.land - ret, ret };
}

/**
 * Punt (§8.2): block (punt.block: the receiving team takes over blockBack yards behind the snap),
 * then the flight (pins from pinFrom on), touchback in the end zone, muff, fair catch or return.
 */
export function resolvePunt(input: KickInput): KickResult {
  const { balance, rng, state } = input;
  const P = balance.punt;
  const { collect, base } = setup(input);
  const ctx = { ...base, mods: collect('KICK', 'RETURN') };
  const seconds = rng.int(balance.playTime.punt.min, balance.playTime.punt.max);
  const from = state.ballOn10 / TENTHS;
  if (rng.chance(P.block)) {
    const end10 = state.ballOn10 - Math.round(P.blockBack * TENTHS);
    return {
      outcome: { type: 'PUNT', result: 'RETURN', end10, seconds },
      type: 'PUNT_BLOCKED',
      yards: 0,
      kick: { blocked: true, net: -P.blockBack },
    };
  }
  const f = puntFlight(input, ctx, true);
  if (f.land >= 100)
    return {
      outcome: { type: 'PUNT', result: 'TOUCHBACK', seconds },
      type: 'PUNT_TOUCHBACK',
      yards: 0,
      kick: { gross: f.gross, net: 100 - input.rules.punt.touchbackSpot - from, pinned: f.pinned },
    };
  const l = puntLanding(input, f, ctx);
  const end10 = Math.round(l.end * TENTHS);
  if (l.kind === 'MUFF')
    return {
      outcome: { type: 'PUNT', result: 'KICKING_RECOVERS', end10, seconds },
      type: 'PUNT_MUFF',
      yards: 0,
      kick: { gross: f.gross, net: f.gross, pinned: f.pinned },
    };
  return {
    outcome: { type: 'PUNT', result: 'RETURN', end10, seconds },
    type: 'PUNT',
    yards: 0,
    kick: {
      gross: f.gross,
      net: l.end - from,
      pinned: f.pinned,
      fairCatch: l.kind === 'FAIR',
      ...(l.kind === 'DOWNED' ? { downed: true } : {}),
      ...(l.kind === 'RETURN' ? { returnYards: l.ret } : {}),
      ...(end10 <= 0 ? { returnTd: true } : {}),
    },
  };
}

/**
 * Free kick after a safety (§8, T1-14): a punt from the kicking team's `safetyFreeKickSpot`
 * without blocks or pins. The outcome is a kickoff result in the receiving frame.
 */
export function resolveFreeKick(input: KickInput): KickResult {
  const { balance, rng } = input;
  const { collect, base } = setup(input);
  const ctx = { ...base, mods: collect('KICK', 'RETURN') };
  const spot = input.rules.safetyFreeKickSpot;
  const atSpot = { ...input, state: { ...input.state, ballOn10: spot * TENTHS } };
  const f = puntFlight(atSpot, ctx, false);
  const seconds = rng.int(balance.playTime.kickReturn.min, balance.playTime.kickReturn.max);
  if (f.land >= 100)
    return {
      outcome: { type: 'KICKOFF', result: 'TOUCHBACK' },
      type: 'KICK_TOUCHBACK',
      yards: 0,
      kick: { start: input.rules.kickoff.touchbackSpot },
    };
  const l = puntLanding(atSpot, f, ctx);
  const start = clamp(100 - l.end, 0, 100);
  return {
    outcome: { type: 'KICKOFF', result: 'RETURN', end10: Math.round(start * TENTHS), seconds },
    type: 'KICK_RETURN',
    yards: Math.round(start),
    kick: {
      start,
      fairCatch: l.kind === 'FAIR',
      ...(l.kind === 'RETURN' ? { returnYards: l.ret } : {}),
    },
  };
}

/**
 * The make chance of a kick of `distance` yards (§8.3): base − slope (1 − slopeKpwK (KPW −
 * center)) (D − 25) + kacK (KAC − center), − outOfRangeK per yard beyond rangeBase + rangeK KPW,
 * − clutchPen (1 − CMP/100) in the clutch (§5.2).
 */
function kickChance(
  input: KickInput,
  distance: number,
  ctx: ResolveContext & { flog?: FactorLog },
): number {
  const F = input.balance.fg;
  const e = effOf(ctx, only(input.kicking, 'K'), 'K', true);
  const range = F.rangeBase + F.rangeK * e('KPW');
  const slope = F.slope * (1 - F.slopeKpwK * (e('KPW') - F.center));
  const factors: [string, number][] = [
    ['fieldGoal.distance', -slope * (distance - 25)],
    ['fieldGoal.accuracy', F.kacK * (e('KAC') - F.center)],
  ];
  if (distance > range) factors.push(['fieldGoal.range', -F.outOfRangeK * (distance - range)]);
  if (isClutch(input.state, input.balance))
    factors.push(['fieldGoal.clutch', -F.clutchPen * (1 - e('CMP') / 100)]);
  return prob('fieldGoal', F.base, factors, ctx);
}

/**
 * The kicking team's chance on a field goal from the current line of scrimmage, for decisions
 * (4th down, last seconds; T1-19). No draws, no record.
 */
export function fieldGoalChance(input: Omit<KickInput, 'flog' | 'abilities'>): number {
  const distance = 100 - input.state.ballOn10 / TENTHS + input.rules.fieldGoal.snapDepth + 10;
  const ctx = { balance: input.balance, rng: input.rng, situation: input.situation, mods: [] };
  return kickChance({ ...input }, distance, ctx);
}

/** Field goal from the line of scrimmage: distance = (100 − ball on) + snapDepth + 10. */
export function resolveFieldGoal(input: KickInput): KickResult {
  const { balance, rng, rules, state } = input;
  const { collect, base } = setup(input);
  const ctx = { ...base, mods: collect('KICK') };
  const distance = 100 - state.ballOn10 / TENTHS + rules.fieldGoal.snapDepth + 10;
  const seconds = rng.int(balance.playTime.fieldGoal.min, balance.playTime.fieldGoal.max);
  const blocked = rng.chance(balance.fg.block);
  const good =
    !blocked && rollCheck(rng, kickChance(input, distance, ctx), rerollMode(ctx.mods, 'fieldGoal'));
  return {
    outcome: { type: 'FIELD_GOAL', good, seconds },
    type: good ? 'FG_GOOD' : 'FG_MISS',
    yards: 0,
    kick: { distance, ...(blocked ? { blocked } : {}) },
  };
}

/** PAT kick from `rules.pat.kickSpot`: a field goal of kickSpot + snapDepth + 10 yards. */
export function resolvePatKick(input: KickInput): KickResult {
  const { balance, rng, rules } = input;
  const { collect, base } = setup(input);
  const ctx = { ...base, mods: collect('KICK') };
  const distance = rules.pat.kickSpot + rules.fieldGoal.snapDepth + 10;
  const blocked = rng.chance(balance.fg.block);
  const good =
    !blocked && rollCheck(rng, kickChance(input, distance, ctx), rerollMode(ctx.mods, 'fieldGoal'));
  return {
    outcome: { type: 'PAT', attempt: 'KICK', good },
    type: good ? 'PAT_GOOD' : 'PAT_MISS',
    yards: 0,
    kick: { distance, ...(blocked ? { blocked } : {}) },
  };
}
