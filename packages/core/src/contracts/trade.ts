/**
 * Trades (T4-07): how an AI club values players (OVR, age, potential, abilities, the contract's
 * surplus) × the position demand × its mode (contend / middle / rebuild), and whether it accepts
 * a deal, with the reasons (docs/02 §7.5, docs/06 §4.12). Pure; numbers are content/economy.json.
 * @see docs/02_gdd.md §7.5
 */
import { rosterGroup, type Economy, type PotentialGrade } from '@etoile/content';
import type { Position } from '@etoile/engine';
import { askingSalary, money } from './contracts.ts';

export type TeamMode = 'CONTEND' | 'MIDDLE' | 'REBUILD';

/** The mode from last season's win share. @see docs/02 §7.6 */
export function teamMode(winShare: number, eco: Economy): TeamMode {
  if (winShare >= eco.trade.mode.contend) return 'CONTEND';
  if (winShare <= eco.trade.mode.rebuild) return 'REBUILD';
  return 'MIDDLE';
}

export interface TradePlayer {
  readonly id: number;
  readonly position: Position;
  readonly ovr: number;
  readonly age: number;
  readonly potential: PotentialGrade;
  readonly rarities: readonly string[];
  readonly salary: number;
  readonly yearsLeft: number;
}

export interface ClubView {
  readonly mode: TeamMode;
  /** Position groups short of the ideal. */
  readonly needs: readonly string[];
  /** Position groups above the ideal. */
  readonly surplus: readonly string[];
}

/** A player's value to a club [$M-years]. @see docs/02 §7.5 */
export function tradeValue(p: TradePlayer, club: ClubView, eco: Economy): number {
  const T = eco.trade;
  const worth = askingSalary(
    {
      ovr: p.ovr,
      position: p.position,
      age: p.age,
      rarities: p.rarities,
      popularity: 0,
      personality: 'LEADER',
      morale: 100,
    },
    eco,
  );
  const years = Math.min(T.years, Math.max(1, p.yearsLeft));
  const surplus = (worth - p.salary) * years * T.surplusWeight;
  let v = worth * years + surplus;
  const young = p.age <= T.youngAge;
  const old = p.age >= T.oldAge;
  if (club.mode === 'CONTEND') v *= young ? T.contend.young : old ? T.contend.old : 1;
  if (club.mode === 'REBUILD') {
    v *= young ? T.rebuild.young : old ? T.rebuild.old : 1;
    if (young && (p.potential === 'S' || p.potential === 'A')) v *= T.rebuild.potential;
  }
  const g = rosterGroup(p.position);
  if (club.needs.includes(g)) v *= T.needUp;
  else if (club.surplus.includes(g)) v *= T.needDown;
  return money(Math.max(0, v));
}

export type TradeReason =
  | 'ACCEPT'
  | 'VALUE_LOW'
  | 'NEED_LOW'
  | 'OVERPAID'
  | 'TOO_MANY'
  | 'UNTOUCHABLE'
  | 'LIMIT'
  | 'CAP'
  | 'ROSTER';

export interface TradeVerdict {
  readonly accept: boolean;
  /** Received ÷ (given × threshold): 1 or more is a yes on value. */
  readonly ratio: number;
  readonly receive: number;
  readonly give: number;
  readonly reasons: readonly TradeReason[];
}

/**
 * The AI club's answer to a deal where it `receives` and `gives` players.
 * Hard stops: untouchables, the season's trade limit, more than `maxExtraPlayers` extra players,
 * the cap or the roster after the deal. Otherwise value: receive ≥ give × threshold × (1 + penalty).
 */
export function evaluateTrade(
  d: {
    readonly receives: readonly TradePlayer[];
    readonly gives: readonly TradePlayer[];
    readonly club: ClubView;
    readonly untouchable: ReadonlySet<number>;
    readonly tradesThisSeason: number;
    /** Offers this club refused this turn. */
    readonly refused: number;
    readonly capOk: boolean;
    readonly rosterOk: boolean;
    readonly difficulty: string;
    /** Draft picks' value to the club (T4-08): received and given [$M-years]. */
    readonly receivePicks?: number;
    readonly givePicks?: number;
  },
  eco: Economy,
): TradeVerdict {
  const T = eco.trade;
  const receive = money(d.receives.reduce((t, p) => t + tradeValue(p, d.club, eco), 0) + (d.receivePicks ?? 0));
  const give = money(d.gives.reduce((t, p) => t + tradeValue(p, d.club, eco), 0) + (d.givePicks ?? 0));
  const threshold =
    ((T.threshold as Record<string, number>)[d.difficulty] ?? T.threshold.NORMAL) *
    (1 + T.repeatPenalty * d.refused);
  const ratio = give === 0 ? (receive > 0 ? 9.99 : 0) : receive / (give * threshold);
  const reasons: TradeReason[] = [];
  if (d.gives.some((p) => d.untouchable.has(p.id))) reasons.push('UNTOUCHABLE');
  if (d.tradesThisSeason >= T.maxPerSeason) reasons.push('LIMIT');
  if (d.receives.length - d.gives.length > T.maxExtraPlayers) reasons.push('TOO_MANY');
  if (!d.capOk) reasons.push('CAP');
  if (!d.rosterOk) reasons.push('ROSTER');
  if (ratio < 1) {
    reasons.push('VALUE_LOW');
    if (d.receives.length > 0 && !d.receivePicks && d.receives.every((p) => !d.club.needs.includes(rosterGroup(p.position))))
      reasons.push('NEED_LOW');
    if (d.receives.some((p) => p.salary > askingSalary({ ovr: p.ovr, position: p.position, age: p.age, rarities: p.rarities, popularity: 0, personality: 'LEADER', morale: 100 }, eco) * 1.2))
      reasons.push('OVERPAID');
  }
  const accept = reasons.length === 0 && (d.receives.length + d.gives.length > 0 || receive + give > 0);
  return { accept, ratio: Math.round(ratio * 1000) / 1000, receive, give, reasons: accept ? ['ACCEPT'] : reasons };
}
