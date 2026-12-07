/**
 * Rewards (T5-03): points of an answer, the daily cap, the rested bonus, the wallet (cap and
 * overflow into étoiles), the bonus strength setting and the date guard. One kind of points since
 * T12-19 (ADR-019): no exchange.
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
  readonly dailyCap: number;
  readonly rested: { readonly perDay: number; readonly max: number; readonly first: number };
  readonly walletCap: number;
  readonly overflowRate: number;
  readonly strength: Readonly<Record<BonusStrength, number>>;
  readonly futureDays: number;
}

/**
 * The points an answer is worth before the day's cap: base × form factor, for a due or new card
 * only (an early card is free practice, 0). A new card answered right the first time is worth
 * `base.NEW`.
 * @see docs/02 §10.4
 */
export function answerPoints(a: { mode: Mode; rating: SrsRating; wasDue: boolean; wasNew: boolean }, cfg: RewardConfig): number {
  if (!a.wasDue && !a.wasNew) return 0;
  const base = a.wasNew && a.rating !== 'AGAIN' ? cfg.base.NEW : cfg.base[a.rating];
  return base * (TYPED_MODES.has(a.mode) ? cfg.typedFactor : 1);
}

const dayNumber = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/** The day's counters (docs/08 §11 `daily_learning`). */
export interface DayState {
  readonly date: string;
  /** Points counted against the cap (before the rested bonus and the strength). */
  readonly capped: number;
  /** Points of the first `rested.first` still to get the bonus, and its rate. */
  readonly restedLeft: number;
  readonly restedRate: number;
}

/**
 * The day an answer counts on (docs/05 §8.2): a date before the latest seen goes on that day (its
 * cap carries on); a date more than `futureDays` past it is refused (null: no points).
 */
export function countingDay(today: string, maxSeen: string | null, cfg: RewardConfig): string | null {
  if (maxSeen === null) return today;
  if (today < maxSeen) return maxSeen;
  if (dayNumber(today) - dayNumber(maxSeen) > cfg.futureDays) return null;
  return today;
}

/**
 * The counters of a new study day. Each whole day without study before it adds `rested.perDay`
 * (up to `rested.max`) to the first `rested.first` points of the day.
 * @see docs/02 §10.5
 */
export function startDay(date: string, lastStudyDate: string | null, cfg: RewardConfig): DayState {
  const missed = lastStudyDate === null ? 0 : Math.max(0, dayNumber(date) - dayNumber(lastStudyDate) - 1);
  const restedRate = Math.min(cfg.rested.max, missed * cfg.rested.perDay);
  return { date, capped: 0, restedLeft: restedRate > 0 ? cfg.rested.first : 0, restedRate };
}

/**
 * Credits `points` on the day: up to the daily cap, the rested bonus on top for the first
 * points, all × the bonus strength (DISPLAY_ONLY earns nothing).
 * @see docs/02 §10.5, §10.7
 */
export function creditDay(day: DayState, points: number, strength: BonusStrength, cfg: RewardConfig): { day: DayState; earned: number } {
  const counted = Math.max(0, Math.min(points, cfg.dailyCap - day.capped));
  const rested = Math.min(counted, day.restedLeft);
  const earned = (counted + rested * day.restedRate) * cfg.strength[strength];
  return { day: { ...day, capped: day.capped + counted, restedLeft: day.restedLeft - rested }, earned };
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
