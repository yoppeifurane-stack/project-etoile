/**
 * The learning's tailwind in learning.db (T19-05, ADR-025 B, docs/02 §17.2): graded right answers
 * counted in `recordReview`'s batch (as the topics), kept in `learning_profile.tailwind` up to the
 * cap and shared by every save; a week's practice draws from it (given back when the save refuses).
 * @see docs/02_gdd.md §17.2, docs/08_data_model.md §11
 */
import { tailwindCredit, tailwindDraw, type BonusStrength, type TailwindConfig } from '@etoile/learning';
import type { SqlExecutor, SqlStatement } from '../index.ts';

/** The stock now (graded right answers kept). */
export async function tailwindStock(db: SqlExecutor): Promise<number> {
  const [p] = await db.query('SELECT tailwind FROM learning_profile WHERE id = 1');
  return Number(p?.['tailwind'] ?? 0);
}

/** The statements that count one answer (run in `recordReview`'s batch). */
export async function tailwindStatements(db: SqlExecutor, counts: boolean, cfg: TailwindConfig): Promise<SqlStatement[]> {
  if (!counts) return [];
  const s = await tailwindStock(db);
  const next = tailwindCredit(s, true, cfg);
  return next === s ? [] : [{ sql: 'UPDATE learning_profile SET tailwind = ? WHERE id = 1', params: [next] }];
}

/**
 * Draws a week's share from the stock (nothing at 「表示のみ」): the answers taken and the week's
 * percent. The save then keeps it; when the save refuses, `returnTailwind` gives it back.
 * @see docs/02 §17.2, ADR-021 (no two-phase spend)
 */
export async function drawTailwind(db: SqlExecutor, strength: BonusStrength, cfg: TailwindConfig): Promise<{ readonly use: number; readonly pct: number }> {
  const d = tailwindDraw(await tailwindStock(db), strength, cfg);
  if (d.use > 0) await db.execBatch([{ sql: 'UPDATE learning_profile SET tailwind = MAX(0, tailwind - ?) WHERE id = 1', params: [d.use] }]);
  return d;
}

/** Gives a draw back (the save had the week's already), up to the cap. */
export async function returnTailwind(db: SqlExecutor, answers: number, cfg: Pick<TailwindConfig, 'cap'>): Promise<void> {
  if (answers <= 0) return;
  await db.execBatch([{ sql: 'UPDATE learning_profile SET tailwind = MIN(?, tailwind + ?) WHERE id = 1', params: [cfg.cap, answers] }]);
}
