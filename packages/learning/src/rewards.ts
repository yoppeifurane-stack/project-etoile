/**
 * Rewards (T5-03): points of an answer, the daily cap, the rested bonus, the wallet (cap and
 * overflow into étoiles), the 2:1 exchange, the bonus strength setting and the date guard.
 * Days are the device's local dates 'YYYY-MM-DD', given by the caller.
 * @see docs/02_gdd.md §10.4–10.5, §10.7, docs/05_balance.md §8.2
 */
import type { SrsRating } from './schedule.ts';
import { MODE_POINTS, POINT_TYPES, TYPED_MODES, type Mode, type PointType } from './types.ts';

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
  readonly exchangeRate: number;
  readonly strength: Readonly<Record<BonusStrength, number>>;
  readonly futureDays: number;
}

/**
 * The points an answer is worth before the day's cap: base × form factor, for a due or new card
 * only (an early card is free practice, 0). A new card answered right the first time is worth
 * `base.NEW`.
 * @see docs/02 §10.4
 */
export function answerPoints(a: { mode: Mode; rating: SrsRating; wasDue: boolean; wasNew: boolean }, cfg: RewardConfig): { type: PointType; points: number } {
  const type = MODE_POINTS[a.mode];
  if (!a.wasDue && !a.wasNew) return { type, points: 0 };
  const base = a.wasNew && a.rating !== 'AGAIN' ? cfg.base.NEW : cfg.base[a.rating];
  return { type, points: base * (TYPED_MODES.has(a.mode) ? cfg.typedFactor : 1) };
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

export const WALLET_TYPES = [...POINT_TYPES, 'ETOILE'] as const;
export type WalletType = (typeof WALLET_TYPES)[number];
export type Wallet = Readonly<Record<WalletType, number>>;

export const emptyWallet = (): Wallet => ({ IT: 0, TD: 0, MP: 0, ETOILE: 0 });

/**
 * Adds points of a type; above the cap of the type they go into étoiles at `overflowRate`:1.
 * @see docs/02 §10.5
 */
export function addToWallet(w: Wallet, type: PointType, amount: number, cfg: RewardConfig): { wallet: Wallet; overflow: number } {
  const room = Math.max(0, cfg.walletCap - w[type]);
  const kept = Math.min(amount, room);
  const overflow = (amount - kept) / cfg.overflowRate;
  return { wallet: { ...w, [type]: w[type] + kept, ETOILE: w.ETOILE + overflow }, overflow };
}

/**
 * Exchanges points between types at `exchangeRate`:1 (`get` of `to` for `get` × rate of `from`).
 * Null when `from` is short or `to` would pass its cap.
 * @see docs/02 §10.4
 */
export function exchange(w: Wallet, from: PointType, to: PointType, get: number, cfg: RewardConfig): Wallet | null {
  const cost = get * cfg.exchangeRate;
  if (from === to || get <= 0 || w[from] < cost || w[to] + get > cfg.walletCap) return null;
  return { ...w, [from]: w[from] - cost, [to]: w[to] + get };
}
