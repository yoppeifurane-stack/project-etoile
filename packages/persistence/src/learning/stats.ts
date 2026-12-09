/**
 * learning.db for the screens (T5-07): the day's points, the decks, and the statistics (no
 * streak: the study days of the month, docs/02 §10.5).
 * @see docs/06_ui_ux.md §4.15
 */
import { CARD_STATES, MODES, type Mode } from '@etoile/learning';
import type { SqlExecutor } from '../index.ts';

const n = (v: unknown) => Number(v ?? 0);

/** Points of a day (after the cap), by type, and what counts against the cap. */
export async function dayPoints(db: SqlExecutor, localDate: string): Promise<{ points: number; capped: number; reviews: number }> {
  const [r] = await db.query('SELECT * FROM daily_learning WHERE local_date = ?', [localDate]);
  return { points: n(r?.['points']), capped: n(r?.['capped']), reviews: n(r?.['reviews']) };
}

export interface DeckRow {
  readonly id: string;
  readonly name: string;
  readonly source: 'BUILTIN' | 'USER';
  readonly enabled: boolean;
  readonly words: number;
}

export async function listDecks(db: SqlExecutor): Promise<DeckRow[]> {
  const rows = await db.query(
    `SELECT d.deck_id, d.name, d.source, d.enabled, COUNT(i.item_id) AS words FROM vocab_decks d
       LEFT JOIN vocab_items i ON i.deck_id = d.deck_id GROUP BY d.deck_id ORDER BY d.source, d.deck_id`,
  );
  return rows.map((r) => ({ id: String(r['deck_id']), name: String(r['name']), source: r['source'] === 'USER' ? 'USER' : 'BUILTIN', enabled: n(r['enabled']) === 1, words: n(r['words']) }));
}

export async function setDeckEnabled(db: SqlExecutor, deckId: string, enabled: boolean): Promise<void> {
  await db.execBatch([{ sql: 'UPDATE vocab_decks SET enabled = ? WHERE deck_id = ?', params: [enabled ? 1 : 0, deckId] }]);
}

/** A new id for a user's deck (`user_1`, `user_2` …). */
export async function nextUserDeckId(db: SqlExecutor): Promise<string> {
  const rows = await db.query(`SELECT deck_id FROM vocab_decks WHERE deck_id LIKE 'user_%'`);
  const max = Math.max(0, ...rows.map((r) => Number(String(r['deck_id']).slice(5)) || 0));
  return `user_${max + 1}`;
}

export interface LearningStats {
  /** Words whose recognition card has left the learning steps (Review), by CEFR (null = user words). */
  readonly learnedByCefr: readonly { cefr: string | null; learned: number; total: number }[];
  /** Share of due reviews answered right in the last 30 days (null: none). */
  readonly retention: number | null;
  /** Cards due each of the next 7 days (today first, overdue included). */
  readonly dueForecast: readonly number[];
  /** Right answers by form (all time). */
  readonly byMode: readonly { mode: Mode; reviews: number; correct: number }[];
  /**
   * Study days in the game month of `localDate` (the learning calendar, T23-05): days with a graded
   * answer (a due review or a new card; early practice alone does not count). No streak, docs/02 §10.5.
   */
  readonly daysThisMonth: number;
}

const DAY = 86_400_000;

/** @see docs/06 §4.15 (statistics tab) */
export async function learningStats(db: SqlExecutor, now: string, localDate: string): Promise<LearningStats> {
  const learned = await db.query(
    `SELECT i.cefr, COUNT(*) AS total, SUM(CASE WHEN c.state = ? THEN 1 ELSE 0 END) AS learned
       FROM vocab_items i JOIN vocab_decks d ON d.deck_id = i.deck_id AND d.enabled = 1
       LEFT JOIN vocab_cards c ON c.item_id = i.item_id AND c.mode = 'RECOG'
      GROUP BY i.cefr ORDER BY i.cefr`,
    [CARD_STATES.REVIEW],
  );
  const since = new Date(Date.parse(`${localDate}T00:00:00Z`) - 30 * DAY).toISOString().slice(0, 10);
  const [ret] = await db.query('SELECT COUNT(*) AS n, SUM(correct) AS ok FROM review_logs WHERE was_due = 1 AND local_date > ?', [since]);
  const cards = await db.query(
    `SELECT c.due FROM vocab_cards c JOIN vocab_items i ON i.item_id = c.item_id JOIN vocab_decks d ON d.deck_id = i.deck_id
      WHERE d.enabled = 1 AND c.suspended = 0 AND c.state <> ?`,
    [CARD_STATES.NEW],
  );
  const t0 = Date.parse(now);
  const forecast = Array.from({ length: 7 }, () => 0);
  for (const c of cards) {
    const d = Math.max(0, Math.ceil((Date.parse(String(c['due'])) - t0) / DAY));
    if (d < 7) forecast[d]!++;
  }
  const modes = await db.query('SELECT mode, COUNT(*) AS n, SUM(correct) AS ok FROM review_logs GROUP BY mode');
  const month = localDate.slice(0, 7);
  const [days] = await db.query(`SELECT COUNT(DISTINCT local_date) AS n FROM review_logs WHERE local_date LIKE ? AND (was_due = 1 OR was_new = 1)`, [`${month}-%`]);
  return {
    learnedByCefr: learned.map((r) => ({ cefr: r['cefr'] === null ? null : String(r['cefr']), learned: n(r['learned']), total: n(r['total']) })),
    retention: n(ret?.['n']) > 0 ? n(ret?.['ok']) / n(ret?.['n']) : null,
    dueForecast: forecast,
    byMode: MODES.map((mode) => {
      const r = modes.find((x) => x['mode'] === mode);
      return { mode, reviews: n(r?.['n']), correct: n(r?.['ok']) };
    }),
    daysThisMonth: n(days?.['n']),
  };
}
