/**
 * The players' life cycle (T4-03): weekly growth by experience up to hidden caps, decline and
 * retirement at O1, and the weekly condition, season fatigue, morale and popularity. Pure: every
 * coefficient comes from content/development.json and every draw from the given rng.
 * @see docs/02_gdd.md §6
 */
import type { Development, GrowthType, Personality, PotentialGrade } from '@etoile/content';
import {
  ATTR_CODES,
  dmath,
  type AttrCode,
  type Attrs,
  type Condition,
  type Position,
  type Rng,
} from '@etoile/engine';

/** Age in a season year. */
export function ageIn(birthYear: number, year: number): number {
  return year - birthYear;
}

/** The experience the next point of an attribute costs: base × (1 + max(0, v − pivot)/scale)^1.5. @see docs/02 §6.2 */
export function growthCost(value: number, dev: Development): number {
  const C = dev.growth.cost;
  const x = 1 + Math.max(0, value - C.pivot) / C.scale;
  return C.base * x * Math.sqrt(x);
}

function tableAt(t: { readonly from: number; readonly factors: readonly number[] }, age: number) {
  const i = Math.min(t.factors.length - 1, Math.max(0, age - t.from));
  return t.factors[i]!;
}

/** The weekly factor of an attribute: age table × growth type × potential. @see docs/02 §6.2 */
export function growthFactor(
  attr: AttrCode,
  p: { readonly age: number; readonly growthType: GrowthType; readonly potential: PotentialGrade },
  dev: Development,
): number {
  const G = dev.growth;
  const mental = G.mental.includes(attr);
  if (mental && p.age > G.mentalUntil) return 0;
  const age = mental ? tableAt(G.mentalAge, p.age) : tableAt(G.age, p.age);
  const T = G.types[p.growthType];
  const type = !T
    ? 1
    : p.age <= T.youngUntil
      ? T.young
      : p.age >= T.prime[0] && p.age <= T.prime[1]
        ? T.primeFactor
        : 1;
  return age * type * (G.potential[p.potential] ?? 1);
}

export interface Growing {
  readonly age: number;
  readonly growthType: GrowthType;
  readonly potential: PotentialGrade;
  readonly attrs: Attrs;
  readonly caps: Attrs;
  readonly exp: Readonly<Partial<Record<AttrCode, number>>>;
}

/**
 * One week of growth: practice and snaps give every attribute experience × its factor; each full
 * cost buys +1 up to the cap (experience at the cap does not pile up). @see docs/02 §6.2
 */
export function weeklyGrowth(
  p: Growing,
  snaps: number,
  dev: Development,
  /** Practice experience × per attribute (T4-04's plan and menu); 1 = the default week. */
  practice: number | Readonly<Record<AttrCode, number>> = 1,
): { readonly attrs: Attrs; readonly exp: Record<AttrCode, number> } {
  const gainOf = (a: AttrCode) =>
    dev.growth.weeklyPractice * (typeof practice === 'number' ? practice : practice[a]) +
    dev.growth.perSnap * snaps;
  const attrs = { ...p.attrs } as Record<AttrCode, number>;
  const exp = {} as Record<AttrCode, number>;
  for (const a of ATTR_CODES) {
    let e = (p.exp[a] ?? 0) + gainOf(a) * growthFactor(a, p, dev);
    let v = attrs[a];
    const cap = Math.max(v, p.caps[a]);
    while (v < cap && e >= growthCost(v, dev)) {
      e -= growthCost(v, dev);
      v++;
    }
    if (v >= cap) e = Math.min(e, growthCost(v, dev));
    attrs[a] = v;
    exp[a] = Math.round(e * 100) / 100;
  }
  return { attrs, exp };
}

/**
 * Hidden caps for a player without them: the grade's peak OVR (uniform in its range, moved by
 * `peakShift`, the talent thermostat's potential shift of docs/05 §7.1) gives the headroom over
 * today's OVR; each attribute gets it with noise, never below today's value.
 * @see docs/04 §1 (hidden layer), docs/02 §6.2, docs/05 §7.1
 */
export function initialCaps(
  attrs: Attrs,
  ovrNow: number,
  potential: PotentialGrade,
  dev: Development,
  rng: Rng,
  peakShift = 0,
): Attrs {
  const [lo, hi] = dev.caps.peak[potential] ?? [ovrNow, ovrNow];
  const head = Math.max(0, rng.int(lo, hi) + Math.round(peakShift) - ovrNow);
  return Object.fromEntries(
    ATTR_CODES.map((a) => [
      a,
      Math.min(dev.caps.max, Math.max(attrs[a], Math.round(attrs[a] + head + rng.normal(0, dev.caps.sd)))),
    ]),
  ) as Attrs;
}

/** The age decline starts for a position and growth type. @see docs/02 §6.1 */
export function declineStart(position: Position, growthType: GrowthType, dev: Development): number {
  return (dev.decline.start[position] ?? 30) + (dev.growth.types[growthType]?.declineShift ?? 0);
}

/**
 * The yearly decline at O1 (age already this year's): physical attributes lose the year's range,
 * other attributes `otherShare` of it (mental ones only after `mentalUntil`). @see docs/02 §6.3
 */
export function annualDecline(
  p: {
    readonly age: number;
    readonly position: Position;
    readonly growthType: GrowthType;
    readonly attrs: Attrs;
  },
  dev: Development,
  rng: Rng,
): Attrs {
  const years = p.age - declineStart(p.position, p.growthType, dev);
  if (years < 1) return p.attrs;
  const D = dev.decline;
  const [lo, hi] = D.byYear[Math.min(years, D.byYear.length) - 1]!;
  const speed = dev.growth.types[p.growthType]?.declineSpeed ?? 1;
  const out = { ...p.attrs } as Record<AttrCode, number>;
  for (const a of ATTR_CODES) {
    const mental = dev.growth.mental.includes(a);
    if (mental && p.age <= dev.growth.mentalUntil) continue;
    const share = D.physical.includes(a) ? 1 : D.otherShare;
    const loss = rng.uniform(lo, hi) * speed * share;
    const whole = Math.floor(loss);
    out[a] = Math.max(1, out[a] - whole - (rng.chance(loss - whole) ? 1 : 0));
  }
  return out;
}

/** P(retire) at O1. @see docs/02 §6.7 */
export function retirementChance(
  p: {
    readonly age: number;
    readonly ovr: number;
    readonly seriousInjury: boolean;
    /** A free agent nobody signed (docs/02 §6.7, T4-14). */
    readonly freeAgent?: boolean;
    readonly personality: Personality;
  },
  dev: Development,
): number {
  const R = dev.retirement;
  if (p.age >= R.maxAge) return 1;
  if (p.age < R.minAge) return 0;
  return dmath.sigmoid(
    R.bias +
      R.age * (p.age - R.agePivot) +
      R.ovr * (R.ovrPivot - p.ovr) +
      (p.seriousInjury ? R.injury : 0) +
      (p.freeAgent ? R.freeAgent : 0) +
      (R.personality[p.personality] ?? 0),
  );
}

export const CONDITIONS: readonly Condition[] = ['AWFUL', 'POOR', 'NORMAL', 'GOOD', 'GREAT'];

/** The weekly Markov step of condition: ±1 step, shifted by morale, down more when tired. @see docs/02 §6.4 */
export function nextCondition(
  c: Condition,
  p: { readonly morale: number; readonly fatigue: number },
  dev: Development,
  rng: Rng,
): Condition {
  const C = dev.condition;
  const shift = C.morale * (p.morale - 50);
  const up = Math.min(1, Math.max(0, C.up + shift / 2));
  const down = Math.min(1 - up, Math.max(0, C.down - shift / 2 + (p.fatigue >= dev.fatigue.high ? C.tired : 0)));
  const i = CONDITIONS.indexOf(c);
  const r = rng.next();
  const j = r < up ? i + 1 : r < up + down ? i - 1 : i;
  return CONDITIONS[Math.min(CONDITIONS.length - 1, Math.max(0, j))]!;
}

/** Season fatigue 0–100: snaps add, the week's rest takes away. @see docs/02 §6.5 */
export function nextFatigue(f: number, snaps: number, dev: Development): number {
  const F = dev.fatigue;
  return Math.round(Math.min(100, Math.max(0, f + F.perSnap * snaps - F.weeklyRecovery)) * 10) / 10;
}

export interface MoraleWeek {
  readonly personality: Personality;
  /** The team's game this week. */
  readonly result?: 'W' | 'L' | 'T';
  /** A starter by OVR at the position (expects to play). */
  readonly starter: boolean;
  /** The share of the team's snaps the player was on the field (0–1), when the team played. */
  readonly snapShare?: number;
}

/** Morale 0–100: results, playing time against expectation, then drift toward rest. @see docs/02 §6.6 */
export function nextMorale(m: number, w: MoraleWeek, dev: Development): number {
  const M = dev.morale;
  let d = 0;
  const feel = M.results[w.personality] ?? 1;
  if (w.result === 'W') d += M.win * feel;
  if (w.result === 'L') d += M.loss * feel;
  if (w.starter && w.snapShare !== undefined && w.snapShare < M.benchShare)
    d += M.benched * (M.playingTime[w.personality] ?? 1);
  const v = m + d;
  const drift = v < M.rest ? Math.min(M.drift, M.rest - v) : -Math.min(M.drift, v - M.rest);
  return Math.round(Math.min(100, Math.max(0, v + drift)));
}

export interface PopularityWeek {
  readonly touchdowns: number;
  readonly win: boolean;
  readonly playoffWin: boolean;
  readonly playerOfWeek: boolean;
  readonly seasonAwards: number;
}

/** Popularity 0–100: big plays, wins, awards; decays toward rest. @see docs/02 §6.6 */
export function nextPopularity(p: number, w: PopularityWeek, dev: Development): number {
  const P = dev.popularity;
  const gain =
    P.touchdown * w.touchdowns +
    (w.win ? P.win : 0) +
    (w.playoffWin ? P.playoffWin : 0) +
    (w.playerOfWeek ? P.playerOfWeek : 0) +
    P.seasonAward * w.seasonAwards;
  const v = p + gain - P.decay * (p - P.rest);
  return Math.round(Math.min(100, Math.max(0, v)));
}
