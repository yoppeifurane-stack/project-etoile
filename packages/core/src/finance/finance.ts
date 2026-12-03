/**
 * The club's money (T4-10): what a turn books (income and expenses, spread over the year), the
 * automatic loan and the crisis, the facilities (cost, time, upkeep, effect), the clubs'
 * popularity at the year's end and the AI's facility investment. Pure; the numbers are
 * content/finance.json, in $M of the first year's cap and scaled by the cap (`scale`).
 * @see docs/02_gdd.md §8.2–8.5
 */
import { FACILITY_KINDS, type Finance, type FacilityKind } from '@etoile/content';
import type { TeamMode } from '../contracts/trade.ts';

export type LedgerCategory =
  | 'MEDIA'
  | 'TICKETS'
  | 'SPONSOR'
  | 'MERCH'
  | 'PRIZE'
  | 'SALARY'
  | 'STAFF'
  | 'FACILITY_UPKEEP'
  | 'SCOUTING'
  | 'STADIUM'
  | 'CONSTRUCTION'
  | 'LOAN_INTEREST'
  | 'CAP_FLOOR_FINE'
  | 'SHARING'
  | 'OWNER';

/** The categories pooled by the league's revenue sharing (T4-17). */
export const SHARED_CATEGORIES: readonly LedgerCategory[] = ['TICKETS', 'SPONSOR', 'MERCH'];

export interface LedgerEntry {
  readonly category: LedgerCategory;
  /** Income positive, expenses negative [$M]. */
  readonly amount: number;
}

export type FacilityLevels = Readonly<Record<FacilityKind, number>>;

const lv = (levels: FacilityLevels, k: FacilityKind) => Math.min(5, Math.max(1, levels[k] ?? 1));

/** A facility's effect at its level (training exp ×, recovery ×, scouting ×, seats, initial points). */
export function facilityEffect(kind: FacilityKind, level: number, f: Finance): number {
  return f.facilities[kind].effect[Math.min(5, Math.max(1, level)) - 1]!;
}

/** The medical centre's injury rate × at its level. @see docs/02 §8.5 */
export function injuryRateOf(level: number, f: Finance): number {
  return f.facilities.MEDICAL.injury?.[Math.min(5, Math.max(1, level)) - 1] ?? 1;
}

/** The academy's AI board noise × at its level. */
export function boardNoiseOf(level: number, f: Finance): number {
  return f.facilities.ACADEMY.noise?.[Math.min(5, Math.max(1, level)) - 1] ?? 1;
}

/** Weeks out after the medical centre (a season-ending injury stays one). @see docs/02 §8.5 */
export function recoveredWeeks(weeks: number, level: number, f: Finance): number {
  if (weeks <= 0 || weeks >= 99) return weeks;
  return Math.max(1, Math.ceil(weeks / facilityEffect('MEDICAL', level, f) - 1e-9));
}

/** Scouting points × from the analytics department and the scouting budget. @see docs/02 §8.3, §8.5 */
export function scoutingFactor(analyticsLevel: number, budget: number, f: Finance): number {
  const S = f.expense.scouting;
  return facilityEffect('ANALYTICS', analyticsLevel, f) * (1 + S.perM * (budget - S.default));
}

/** The cost and the turns of the next level (undefined at Lv5). */
export function upgradeOf(kind: FacilityKind, level: number, f: Finance, scale = 1) {
  if (level >= 5) return undefined;
  const F = f.facilities[kind];
  return { to: level + 1, cost: F.cost[level - 1]! * scale, weeks: F.weeks[level - 1]! };
}

/**
 * The turn a work ordered at `turnIndex` is done. The stadium is built over an off-season: at the
 * first P1 at least `weeks` turns away. @see docs/02 §8.5
 */
export function completionTurn(
  kind: FacilityKind,
  weeks: number,
  turnIndex: number,
  turnsPerYear: number,
  p1Ordinal: number,
): number {
  if (kind !== 'STADIUM') return turnIndex + weeks;
  let t = Math.floor(turnIndex / turnsPerYear) * turnsPerYear + p1Ordinal;
  while (t < turnIndex + weeks) t += turnsPerYear;
  return t;
}

/** Upkeep a year of all facilities [$M]. */
export function upkeepOf(levels: FacilityLevels, f: Finance): number {
  return FACILITY_KINDS.reduce((t, k) => t + f.facilities[k].upkeep[lv(levels, k) - 1]!, 0);
}

/** Ticket income of one home game [$M]: seats × attendance × price. @see docs/02 §8.2 */
export function ticketIncome(
  o: { readonly stadiumLevel: number; readonly popularity: number; readonly winShare: number },
  f: Finance,
  scale = 1,
): number {
  const T = f.income.tickets;
  const A = T.attendance;
  const L = Math.min(5, Math.max(1, o.stadiumLevel));
  const rate = Math.min(
    A.max,
    Math.max(A.min, A.base + A.perPopularity * (o.popularity - 50) + A.perWinShare * (o.winShare - 0.5) + A.perLevel * (L - 1)),
  );
  const seats = facilityEffect('STADIUM', L, f);
  return (seats * rate * (T.price + T.pricePerLevel * (L - 1)) * scale) / 1e6;
}

/** Sponsors a year [$M]: market and the club's popularity. @see docs/02 §8.2 */
export function sponsorIncome(market: number, popularity: number, f: Finance, scale = 1): number {
  const S = f.income.sponsor;
  return Math.min(S.max, Math.max(S.min, S.base + S.perMarket * market + S.perPopularity * (popularity - 50))) * scale;
}

/** Merchandise a year [$M]: the players' popularity, the top ones counting most. @see docs/02 §8.2 */
export function merchIncome(popularity: readonly number[], f: Finance, scale = 1): number {
  const M = f.income.merch;
  const top = [...popularity].sort((a, b) => b - a).slice(0, M.top);
  let w = 1;
  let points = 0;
  for (const p of top) {
    points += p * w;
    w *= M.decay;
  }
  return Math.min(M.max, M.base + M.perPoint * points) * scale;
}

export interface TurnBook {
  /** The turn's code (W1–W18 are the regular season). */
  readonly turnCode: string;
  readonly turnsPerYear: number;
  /** cap / the first year's cap. */
  readonly scale: number;
  readonly market: number;
  readonly popularity: number;
  /** The season's win share so far (0.5 before the first game). */
  readonly winShare: number;
  readonly levels: FacilityLevels;
  /** Home games played this turn. */
  readonly homeGames: number;
  /** This season's salaries and dead cap [$M]. */
  readonly payroll: number;
  readonly playerPopularity: readonly number[];
  readonly scoutingBudget: number;
  readonly loan: number;
  /** Prize money this turn (playoffs, final, champion) [$M, already scaled]. */
  readonly prize: number;
  /** The cap floor's fine this turn [$M]. */
  readonly fine: number;
  /** The staff's salaries this year [$M] (T4-11); default the content's fixed amount. */
  readonly staff?: number;
}

/**
 * What a turn books: the media, sponsors, merchandise and salaries over the 18 regular weeks, the
 * tickets of home games, the staff, upkeep, scouting, stadium and interest over the whole year.
 * @see docs/02 §8.2–8.3 「週ごとに収支を記帳」
 */
export function turnLedger(b: TurnBook, f: Finance): LedgerEntry[] {
  const out: LedgerEntry[] = [];
  const add = (category: LedgerCategory, amount: number) => {
    if (Math.abs(amount) > 1e-9) out.push({ category, amount: Math.round(amount * 1e4) / 1e4 });
  };
  const regular = /^W\d+$/.test(b.turnCode);
  const year = b.turnsPerYear;
  if (regular) {
    add('MEDIA', (f.income.media * b.scale) / 18);
    add('SPONSOR', sponsorIncome(b.market, b.popularity, f, b.scale) / 18);
    add('MERCH', merchIncome(b.playerPopularity, f, b.scale) / 18);
    add('SALARY', -b.payroll / 18);
  }
  if (b.homeGames > 0)
    add('TICKETS', b.homeGames * ticketIncome({ stadiumLevel: b.levels.STADIUM, popularity: b.popularity, winShare: b.winShare }, f, b.scale));
  add('PRIZE', b.prize);
  add('STAFF', -(b.staff ?? f.expense.staff * b.scale) / year);
  add('FACILITY_UPKEEP', -(upkeepOf(b.levels, f) * b.scale) / year);
  add('SCOUTING', -b.scoutingBudget / year);
  add('STADIUM', -(f.expense.stadium * b.scale) / year);
  add('LOAN_INTEREST', -(b.loan * f.loan.rate) / year);
  add('CAP_FLOOR_FINE', -b.fine);
  return out;
}

/**
 * League revenue sharing (T4-17, ADR-007): each club puts `sharing.share` of its shared income
 * (tickets, sponsors, merchandise) in a pool split equally. Returns each club's net amount
 * (received − paid; the sum over the league is 0). Clubs in `gross` order do not matter.
 * @see docs/02 §8.2
 */
export function revenueSharing(gross: ReadonlyMap<string, number>, f: Finance): Map<string, number> {
  const share = f.sharing.share;
  const clubs = [...gross.keys()].sort();
  const out = new Map<string, number>();
  if (clubs.length === 0) return out;
  const pool = clubs.reduce((t, c) => t + gross.get(c)! * share, 0);
  for (const c of clubs) out.set(c, Math.round((pool / clubs.length - gross.get(c)! * share) * 1e4) / 1e4);
  return out;
}

/**
 * The owner's injection (T4-17): a club in the crisis gets its cash's shortfall plus the cushion
 * (× scale), so the loan falls below its limit once the cash is settled; 0 for any other club.
 * @see docs/02 §8.3
 */
export function ownerInjection(cash: number, loan: number, f: Finance, scale = 1): number {
  if (!isCrisis(cash, loan, f)) return 0;
  return Math.round((-cash + f.owner.cushion * scale) * 1e4) / 1e4;
}

/** The cap floor's fine: what the payroll falls short of floor × cap. @see docs/02 §8.3 */
export function capFloorFine(payroll: number, cap: number, floor: number): number {
  return Math.max(0, cap * floor - payroll);
}

/**
 * The cash after the turn and the automatic loan: a shortfall is borrowed up to the limit, spare
 * cash pays the loan back. Beyond the limit the cash stays negative: the crisis. @see docs/02 §8.3
 */
export function settleCash(cash: number, loan: number, f: Finance): { cash: number; loan: number; crisis: boolean } {
  let c = cash;
  let l = loan;
  if (c < 0) {
    const borrow = Math.min(-c, Math.max(0, f.loan.max - l));
    c += borrow;
    l += borrow;
  } else if (l > 0) {
    const repay = Math.min(c, l);
    c -= repay;
    l -= repay;
  }
  const r = (x: number) => Math.round(x * 1e4) / 1e4;
  return { cash: r(c), loan: r(l), crisis: isCrisis(c, l, f) };
}

/** The crisis: the loan at its limit and still short. No contracts above the minimum, no building. */
export function isCrisis(cash: number, loan: number, f: Finance): boolean {
  return cash < -1e-9 && loan >= f.loan.max - 1e-9;
}

/** The club's popularity after a season. @see docs/02 §8.2 (popularity drives tickets and sponsors) */
export function popularityAfter(
  popularity: number,
  o: { readonly winShare: number; readonly playoffs: boolean; readonly champion: boolean },
  f: Finance,
): number {
  const P = f.popularity;
  const raw =
    popularity +
    P.perWinShare * (o.winShare - 0.5) +
    (o.playoffs ? P.playoffs : 0) +
    (o.champion ? P.champion : 0);
  const back = raw + (P.mean - raw) * P.regress;
  return Math.round(Math.min(P.max, Math.max(P.min, back)));
}

/**
 * The AI's facility to upgrade, if any: none under way, out of crisis, the cost leaving the
 * reserve; the lowest level first, ties by the mode's priority. @see docs/02 §7.6, §8.5
 */
export function aiFacilityChoice(
  levels: FacilityLevels,
  mode: TeamMode,
  cash: number,
  building: boolean,
  f: Finance,
  scale = 1,
): FacilityKind | undefined {
  if (building || cash < 0) return undefined;
  const order = f.ai.priority[mode];
  const ranked = [...order].sort((a, b) => lv(levels, a) - lv(levels, b) || order.indexOf(a) - order.indexOf(b));
  for (const k of ranked) {
    const up = upgradeOf(k, lv(levels, k), f, scale);
    if (up && cash - up.cost >= f.ai.reserve * scale) return k;
  }
  return undefined;
}
