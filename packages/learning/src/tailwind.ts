/**
 * The learning's tailwind (T19-05, ADR-025 B, docs/02 §17.2): graded right answers (counted as the
 * topics are) kept as a stock in learning.db, shared by every save, up to `cap`. Each in-game week's
 * practice draws up to `perWeek` of it; the week's practice experience rises by `maxPct` × the share
 * drawn, times the bonus strength's factor (D-09: 「表示のみ」 0, 「控えめ」 half). Pure.
 * @see docs/02_gdd.md §17.2
 */
import type { BonusStrength } from './rewards.ts';

/** The numbers (content/learning.json `tailwind`, 【仮決定】). */
export interface TailwindConfig {
  readonly perWeek: number;
  readonly cap: number;
  /** The week's largest rise of the practice experience, in % (at `perWeek` drawn). */
  readonly maxPct: number;
  readonly strength: Readonly<Record<BonusStrength, number>>;
}

/** The stock after one answer: a graded right answer adds one, up to the cap. @see docs/02 §17.2 */
export function tailwindCredit(stock: number, counts: boolean, cfg: Pick<TailwindConfig, 'cap'>): number {
  return counts ? Math.min(cfg.cap, stock + 1) : Math.min(cfg.cap, stock);
}

/** The week's percent for some answers drawn (0 at 「表示のみ」). @see docs/02 §17.2 */
export function tailwindPct(answers: number, strength: BonusStrength, cfg: TailwindConfig): number {
  if (cfg.perWeek <= 0) return 0;
  return (cfg.maxPct * Math.min(answers, cfg.perWeek) * cfg.strength[strength]) / cfg.perWeek;
}

/**
 * The week's draw from the stock: up to `perWeek`, and its percent. Nothing is drawn when the
 * strength gives none (「表示のみ」: the stock stays).
 * @see docs/02 §17.2
 */
export function tailwindDraw(stock: number, strength: BonusStrength, cfg: TailwindConfig): { readonly use: number; readonly pct: number } {
  if (cfg.strength[strength] <= 0) return { use: 0, pct: 0 };
  const use = Math.max(0, Math.min(stock, cfg.perWeek));
  return { use, pct: tailwindPct(use, strength, cfg) };
}
