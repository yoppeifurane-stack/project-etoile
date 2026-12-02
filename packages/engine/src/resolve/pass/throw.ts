/**
 * The throw: range, ball speed, air yards and air time, separation when the ball arrives, and
 * ball quality (placement).
 * @see docs/03_football_engine.md §6.8.1–6.8.3
 */
import type { BalanceConfig, Route } from '@etoile/content';
import { clamp } from '../../rng/dmath.ts';
import type { Rng } from '../../rng/index.ts';
import type { PlayerSnapshot } from '../../team/types.ts';
import type { ResolveContext } from './man.ts';
import { effOf } from './rush.ts';

/** Longest throw: maxAirBase + maxAirK × THP (THP 70 → 58.1 yd). @see §6.8.1 */
export function maxAir(qb: PlayerSnapshot, ctx: ResolveContext): number {
  const A = ctx.balance.air;
  return A.maxAirBase + A.maxAirK * effOf(ctx, qb, 'QB', true)('THP');
}

/** Ball speed in yards per second: speedBase + speedK × THP. @see §6.8.1 */
export function ballSpeed(qb: PlayerSnapshot, ctx: ResolveContext): number {
  const A = ctx.balance.air;
  return A.speedBase + A.speedK * effOf(ctx, qb, 'QB', true)('THP');
}

/**
 * Air yards: the route depth plus noise. Routes with a catch-depth range (GO) are thrown further
 * the more open the receiver is: min at no separation, max at `air.goSepFull` yards or more.
 * One random draw. @see §6.8.1
 */
export function airYards(
  route: Route,
  sepAtThrow: number,
  rng: Rng,
  balance: BalanceConfig,
): number {
  const A = balance.air;
  const noise = rng.normal(0, A.noise);
  if (route.catchDepth) {
    const { min, max } = route.catchDepth;
    return min + (max - min) * clamp(sepAtThrow / A.goSepFull, 0, 1) + noise;
  }
  return route.depth + noise;
}

/** Seconds in the air: air.base + air yards / speed. @see §6.8.1 */
export function airTime(air: number, speed: number, balance: BalanceConfig): number {
  return balance.air.base + Math.max(0, air) / speed;
}

export interface SepAtCatchInput {
  readonly sepThrow: number;
  readonly airTime: number;
  readonly routeClass: Route['class'];
  readonly coverage: 'MAN' | 'ZONE' | 'OPEN';
  /** Man coverage: how the separation changes during the flight (from the route run). */
  readonly manChange: number;
  /** Zone: the closing defender's effective PRC, or null if nobody is near. */
  readonly closer: number | null;
  /** The quarterback's effective THP. */
  readonly thp: number;
  /** Thrown on the run: the scramble drill keeps opening the coverage. */
  readonly onRun: boolean;
  readonly balance: BalanceConfig;
}

/**
 * Separation when the ball arrives. Man: keeps changing as during the route; zone: the nearest
 * defender breaks on the ball; on the run: the scramble drill continues. A strong arm adds
 * `air.armK × (THP − 70)` on intermediate and deep throws. Every catch then gets
 * `sep.catchOffset`, which calibrates the separation scale to real ball-arrival separation
 * (about 2–3 yd on average in the NFL; T1-10c). @see §6.8.2
 */
export function sepAtCatch(input: SepAtCatchInput): number {
  const A = input.balance.air;
  let sep = input.sepThrow;
  if (input.onRun) sep += input.balance.sep.driftScramble * input.airTime;
  else if (input.coverage === 'MAN') sep += input.manChange;
  else if (input.coverage === 'ZONE' && input.closer !== null) {
    sep -= input.airTime * (A.closeBase + A.closeK * (input.closer - A.closeCenter));
  }
  if (input.routeClass === 'INTER' || input.routeClass === 'DEEP') sep += A.armK * (input.thp - 70);
  // Calibration of the separation scale to real ball-arrival separation (T1-10c).
  return sep + input.balance.sep.catchOffset;
}

export interface BallQualityInput extends ResolveContext {
  readonly qb: PlayerSnapshot;
  readonly receiver: PlayerSnapshot;
  readonly air: number;
  readonly hurried: boolean;
  readonly onRun: boolean;
  /** Quarterback–receiver chemistry 0–100 (docs/04 §11); none for a team without a record. */
  readonly chemistry?: number;
}

/**
 * Ball quality q ~ N(qMeanBase + qMeanK × (A − 70), qSigma), where A is SAC / MAC / DAC by air
 * yards, minus hurried (TUP) and on-the-run (TOR) penalties and the long-throw penalty, plus
 * chemistry; ADD_ATTR abilities come in through eff(). One random draw. @see §6.8.3
 */
export function ballQuality(input: BallQualityInput): number {
  const T = input.balance.throw;
  const A = input.balance.air;
  const e = effOf(input, input.qb, 'QB', true);
  const accAttr = input.air < 10 ? 'SAC' : input.air < 20 ? 'MAC' : 'DAC';
  let acc = e(accAttr);
  if (input.hurried) acc -= T.hurryPen * (1 - e('TUP') / T.attrScale);
  if (input.onRun) acc -= T.movePen * (1 - e('TOR') / T.attrScale);
  if (input.air > A.longThrowStart) {
    acc -= A.longThrowPen * (input.air - A.longThrowStart) * (1 - e('THP') / A.longThrowThpScale);
  }
  // QB–receiver chemistry (docs/04 §11.1): at full size, like abilities (T2-10); centred (T2-15).
  if (input.chemistry !== undefined) {
    const K = input.balance.chemistry;
    acc += clamp(T.chemistryK * (input.chemistry - K.center), -K.accMax, K.accMax);
  }
  return input.rng.normal(T.qMeanBase + T.qMeanK * (acc - 70), T.qSigma);
}
