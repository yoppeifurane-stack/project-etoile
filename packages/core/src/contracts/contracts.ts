/**
 * Contracts (T4-05): the market value, the player's asking salary, the negotiation, the cap and
 * dead money. Pure; the numbers are content/economy.json.
 * @see docs/02_gdd.md §8.1, §8.4
 */
import type { Economy, Personality } from '@etoile/content';
import { dmath, type Position } from '@etoile/engine';

/** Money rounded to $0.01M. */
export const money = (m: number): number => Math.round(m * 100) / 100;

/** The salary cap of the n-th season of the save (0 = the first). @see docs/02 §8.1 */
export function salaryCap(seasonIndex: number, eco: Economy): number {
  let cap = eco.cap.first;
  for (let i = 0; i < seasonIndex; i++) cap *= 1 + eco.cap.growth;
  return money(cap);
}

/**
 * The economy of a year whose cap is `scale` × the first year's (T4-14): the players' value curve,
 * the minimum salary and the rookie scale grow with the cap, as the finance does (docs/02 §8.1
 * 「毎年+3%」). The cap itself is not touched.
 * @see docs/02 §8.1, §8.4
 */
export function economyAt(eco: Economy, scale: number): Economy {
  if (scale === 1) return eco;
  return {
    ...eco,
    minSalary: money(eco.minSalary * scale),
    value: { ...eco.value, base: eco.value.base * scale, scale: eco.value.scale * scale },
    rookie: { ...eco.rookie, first: eco.rookie.first * scale, last: eco.rookie.last * scale },
  };
}

/** value(OVR) [$M] (docs/02 §8.4): OVR 70 ≈ 4.0, 80 ≈ 10.2, 90 ≈ 20.8. */
export function marketValue(ovr: number, eco: Economy): number {
  const V = eco.value;
  const x = Math.max(0, (ovr - V.pivot) / V.span);
  const pow = x <= 0 ? 0 : dmath.exp(V.power * dmath.log(x));
  return V.base + V.scale * pow;
}

function band<T extends { readonly maxAge: number }>(bands: readonly T[], age: number): T {
  return bands.find((b) => age <= b.maxAge) ?? bands[bands.length - 1]!;
}

export interface AskInput {
  readonly ovr: number;
  readonly position: Position;
  readonly age: number;
  /** Rarities of the positive abilities held. */
  readonly rarities: readonly string[];
  readonly popularity: number;
  readonly personality: Personality;
  readonly morale: number;
}

/** The yearly salary the player asks for [$M]. @see docs/02 §8.4 */
export function askingSalary(p: AskInput, eco: Economy): number {
  const ability = p.rarities.reduce(
    (t, r) => t + ((eco.ability as Record<string, number>)[r] ?? 0),
    0,
  );
  const pop = (eco.popularityMax * Math.min(100, Math.max(0, p.popularity))) / 100;
  const mood = p.morale < eco.morale.low ? 1 + eco.morale.lowAdd : 1;
  const ask =
    marketValue(p.ovr, eco) *
    (eco.position[p.position] ?? 1) *
    band(eco.age, p.age).factor *
    (1 + ability + pop) *
    (eco.personality[p.personality] ?? 1) *
    mood;
  return money(Math.max(eco.minSalary, ask));
}

/** Years the player would like at this age. */
export function wantedYears(age: number, eco: Economy): number {
  return band(eco.negotiation.years, age).years;
}

export interface Offer {
  readonly salary: number;
  readonly years: number;
  /** 0–100 */
  readonly guarantee: number;
}

/** Offer value ÷ ask, with the length and the guarantee the player likes. @see docs/02 §8.4 */
export function acceptScore(offer: Offer, ask: number, age: number, eco: Economy): number {
  const N = eco.negotiation;
  const years = 1 - N.yearsPenalty * Math.abs(offer.years - wantedYears(age, eco));
  const guarantee = 1 + N.guaranteeWeight * (offer.guarantee - N.guaranteeBase);
  return (offer.salary / ask) * years * guarantee;
}

export type Answer =
  | { readonly kind: 'ACCEPT'; readonly score: number }
  | { readonly kind: 'COUNTER'; readonly score: number; readonly counter: Offer }
  | { readonly kind: 'REJECT'; readonly score: number };

/**
 * The player's answer: accept from `accept`, a counter-offer from `counter` (between the offer
 * and the ask, at the length the player wants), else no. The last round cannot counter.
 */
export function answerOffer(
  offer: Offer,
  ask: number,
  age: number,
  round: number,
  eco: Economy,
): Answer {
  const N = eco.negotiation;
  const score = acceptScore(offer, ask, age, eco);
  if (score >= N.accept) return { kind: 'ACCEPT', score };
  if (score >= N.counter && round < N.rounds)
    return {
      kind: 'COUNTER',
      score,
      counter: {
        salary: money(Math.max(offer.salary, offer.salary + (ask - offer.salary) * eco.counterShare)),
        years: wantedYears(age, eco),
        guarantee: Math.max(offer.guarantee, N.guaranteeBase),
      },
    };
  return { kind: 'REJECT', score };
}

/**
 * Dead money when a player is released: the unpaid years × salary × guarantee, half this season
 * and half the next (docs/02 §8.4 「当年と翌年に分割計上」). A last-year contract is all this season.
 */
export function deadCap(
  c: { readonly salary: number; readonly yearsLeft: number; readonly guarantee: number },
): { readonly now: number; readonly next: number } {
  const total = money(c.salary * c.yearsLeft * (c.guarantee / 100));
  if (c.yearsLeft <= 1) return { now: total, next: 0 };
  const now = money(total / 2);
  return { now, next: money(total - now) };
}

/** Rookie salary by overall pick (1-based) of `picks`: from first to last, steep at the top (T4-14). @see docs/02 §7.3 */
export function rookieSalary(pick: number, picks: number, eco: Economy): number {
  const R = eco.rookie;
  if (picks <= 1) return money(R.first);
  // From the first to the last pick, falling fast at the top (half the way every `halfLife` picks).
  const k = -0.6931471805599453 / R.halfLife;
  const end = dmath.exp(k * (picks - 1));
  const t = (dmath.exp(k * (pick - 1)) - end) / (1 - end);
  return money(R.last + (R.first - R.last) * t);
}
