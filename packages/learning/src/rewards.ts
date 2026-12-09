/**
 * Rewards (T5-03): points of an answer, the day's counter, the wallet (cap and overflow into
 * étoiles), the bonus strength setting and the date guard. One kind of points since
 * T12-19 (ADR-019): no exchange. No daily cap and no rested bonus since T23-04 (ADR-026): what
 * is studied is what is earned.
 * Days are the device's local dates 'YYYY-MM-DD', given by the caller.
 * @see docs/02_gdd.md §10.4–10.5, §10.7, docs/05_balance.md §8.2
 */
import type { SrsRating } from './schedule.ts';
import { POINT, TYPED_MODES, type Mode } from './types.ts';

export const BONUS_STRENGTHS = ['STANDARD', 'MODEST', 'DISPLAY_ONLY'] as const;
export type BonusStrength = (typeof BONUS_STRENGTHS)[number];

/** The numbers of `content/learning.json` `rewards` (docs/02 §10.4–10.5). */
export interface RewardConfig {
  readonly base: Readonly<Record<SrsRating | 'NEW', number>>;
  readonly typedFactor: number;
  readonly walletCap: number;
  readonly overflowRate: number;
  readonly strength: Readonly<Record<BonusStrength, number>>;
}

/**
 * The points an answer is worth before the bonus strength: base × form factor, for a due or new card
 * only (an early card is free practice, 0). A new card answered right the first time is worth
 * `base.NEW`.
 * @see docs/02 §10.4
 */
export function answerPoints(a: { mode: Mode; rating: SrsRating; wasDue: boolean; wasNew: boolean }, cfg: RewardConfig): number {
  if (!a.wasDue && !a.wasNew) return 0;
  const base = a.wasNew && a.rating !== 'AGAIN' ? cfg.base.NEW : cfg.base[a.rating];
  return base * (TYPED_MODES.has(a.mode) ? cfg.typedFactor : 1);
}

/** The day's counters (docs/08 §11 `daily_learning`). */
export interface DayState {
  readonly date: string;
  /** The day's points before the strength (the column keeps its old name `capped`). */
  readonly capped: number;
}

/**
 * The day an answer counts on (docs/05 §8.2): a date before the latest seen goes on that day (its
 * cap carries on). Since ADR-026 (T23-01) the date is the learning calendar's, which jumps ahead
 * with the game (a season passed), so a date far ahead is no longer refused.
 */
export function countingDay(today: string, maxSeen: string | null, _cfg: RewardConfig): string | null {
  if (maxSeen === null) return today;
  if (today < maxSeen) return maxSeen;
  return today;
}

/**
 * The counters of a new study day.
 * @see docs/02 §10.5
 */
export function startDay(date: string): DayState {
  return { date, capped: 0 };
}

/**
 * Credits `points` on the day × the bonus strength (DISPLAY_ONLY earns nothing). No daily cap and
 * no rested bonus since T23-04: rewards follow what is studied.
 * @see docs/02 §10.5, §10.7, §10.14
 */
export function creditDay(day: DayState, points: number, strength: BonusStrength, cfg: RewardConfig): { day: DayState; earned: number } {
  const counted = Math.max(0, points);
  return { day: { ...day, capped: day.capped + counted }, earned: counted * cfg.strength[strength] };
}

export const WALLET_TYPES = [POINT, 'ETOILE'] as const;
export type WalletType = (typeof WALLET_TYPES)[number];
export type Wallet = Readonly<Record<WalletType, number>>;

export const emptyWallet = (): Wallet => ({ PT: 0, ETOILE: 0 });

/**
 * Adds points; above the wallet's cap they go into étoiles at `overflowRate`:1.
 * @see docs/02 §10.5
 */
export function addToWallet(w: Wallet, amount: number, cfg: RewardConfig): { wallet: Wallet; overflow: number } {
  const room = Math.max(0, cfg.walletCap - w.PT);
  const kept = Math.min(amount, room);
  const overflow = (amount - kept) / cfg.overflowRate;
  return { wallet: { PT: w.PT + kept, ETOILE: w.ETOILE + overflow }, overflow };
}

/**
 * The wallet of before T12-19 (IT, TD, MP) as one (ADR-019): the three balances added up; above the
 * cap, étoiles at `overflowRate`:1 — the same rule as earning. learning.db's migration 0005 does
 * the same in SQL.
 * @see docs/02 §10.5, docs/08 §11
 */
export function mergeWallets(old: { readonly IT: number; readonly TD: number; readonly MP: number; readonly ETOILE: number }, cfg: RewardConfig): { wallet: Wallet; overflow: number } {
  return addToWallet({ PT: 0, ETOILE: old.ETOILE }, old.IT + old.TD + old.MP, cfg);
}
