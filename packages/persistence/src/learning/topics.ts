/**
 * Topics in learning.db (ADR-021, docs/02 §10.12 の1, docs/08 §11, T15-01): counted in
 * `recordReview`'s batch from graded right answers, held up to a cap, used by an action in a save
 * (and given back when the save refuses it). Shared by every save.
 * @see docs/02_gdd.md §10.12, docs/08_data_model.md §11
 */
import { answersToGo, topicCredit, topicGenre, topicWords, type TopicConfig } from '@etoile/learning';
import type { SqlExecutor, SqlStatement } from '../index.ts';

/** The actions that use topics (docs/02 §10.12 の1). */
export const TOPIC_ACTIONS = ['TALK', 'COACHING', 'OUTING', 'VENUE'] as const;
export type TopicAction = (typeof TOPIC_ACTIONS)[number];

export interface Topic {
  readonly topicId: number;
  readonly earnedAt: string;
  readonly genre: string | null;
  /** Item ids of its words, the latest first. */
  readonly words: readonly string[];
}

export interface TopicState {
  /** Held topics, the oldest first. */
  readonly held: readonly Topic[];
  /** Graded right answers toward the next one (stopped at the cap). */
  readonly progress: number;
  readonly perTopic: number;
  readonly cap: number;
}

const held = async (db: SqlExecutor) => Number((await db.query('SELECT COUNT(*) AS n FROM topics WHERE used_at IS NULL'))[0]?.['n'] ?? 0);

/**
 * The statements that count one answer toward topics (run in `recordReview`'s batch). `counts`:
 * a graded right answer of today's cards. The new topic keeps the latest words of the graded right
 * answers, this one first.
 */
export async function topicStatements(
  db: SqlExecutor,
  a: { readonly counts: boolean; readonly itemId: string; readonly now: string; readonly localDate: string },
  cfg: TopicConfig,
): Promise<SqlStatement[]> {
  if (!a.counts) return [];
  const [p] = await db.query('SELECT topic_progress FROM learning_profile WHERE id = 1');
  const s = { progress: Number(p?.['topic_progress'] ?? 0), held: await held(db) };
  const r = topicCredit(s, true, cfg);
  if (r.progress === s.progress && !r.earned) return [];
  const st: SqlStatement[] = [{ sql: 'UPDATE learning_profile SET topic_progress = ? WHERE id = 1', params: [r.progress] }];
  if (r.earned) {
    const recent = await db.query(
      `SELECT c.item_id FROM review_logs l JOIN vocab_cards c ON c.card_id = l.card_id
        WHERE l.correct = 1 AND (l.was_due = 1 OR l.was_new = 1) ORDER BY l.log_id DESC LIMIT ?`,
      [cfg.perTopic - 1],
    );
    const answered = [a.itemId, ...recent.map((x) => String(x['item_id']))];
    const words = topicWords(answered, cfg.words);
    // Its genre (T15-08): the one most of its answers' words have, a tie to the latest.
    const genres = new Map(
      (await db.query(`SELECT item_id, genre FROM vocab_items WHERE item_id IN (${answered.map(() => '?').join(', ')})`, answered)).map((r) => [
        String(r['item_id']),
        r['genre'] === null || r['genre'] === undefined ? null : String(r['genre']),
      ]),
    );
    const genre = topicGenre(answered.map((id) => genres.get(id) ?? null));
    st.push({ sql: 'INSERT INTO topics (earned_at, local_date, genre, words) VALUES (?, ?, ?, ?)', params: [a.now, a.localDate, genre, JSON.stringify(words)] });
  }
  return st;
}

/** Held topics and the count toward the next. @see docs/02 §10.12 の1 */
export async function topicState(db: SqlExecutor, cfg: TopicConfig): Promise<TopicState> {
  const rows = await db.query('SELECT topic_id, earned_at, genre, words FROM topics WHERE used_at IS NULL ORDER BY topic_id');
  const [p] = await db.query('SELECT topic_progress FROM learning_profile WHERE id = 1');
  return {
    held: rows.map((r) => ({
      topicId: Number(r['topic_id']),
      earnedAt: String(r['earned_at']),
      genre: r['genre'] === null || r['genre'] === undefined ? null : String(r['genre']),
      words: JSON.parse(String(r['words'] ?? '[]')) as string[],
    })),
    progress: Number(p?.['topic_progress'] ?? 0),
    perTopic: cfg.perTopic,
    cap: cfg.cap,
  };
}

/** Graded right answers still to go before `need` topics are held. @see docs/02 §10.12 の1 */
export async function topicAnswersToGo(db: SqlExecutor, need: number, cfg: TopicConfig): Promise<number> {
  const s = await topicState(db, cfg);
  return answersToGo({ progress: s.progress, held: s.held.length }, need, cfg);
}

/**
 * Uses `count` held topics for an action in a save: the chosen one first (if held), then the
 * oldest. Returns the topics used, or null (nothing used) when fewer are held.
 * @see docs/02 §10.12 の1, ADR-021 (no two-phase spend)
 */
export async function useTopics(
  db: SqlExecutor,
  a: { readonly count: number; readonly action: TopicAction; readonly save: string; readonly now: string; readonly first?: number },
  cfg: TopicConfig,
): Promise<Topic[] | null> {
  const s = await topicState(db, cfg);
  if (s.held.length < a.count) return null;
  const chosen = s.held.find((t) => t.topicId === a.first);
  const order = chosen ? [chosen, ...s.held.filter((t) => t !== chosen)] : [...s.held];
  const used = order.slice(0, a.count);
  if (used.length)
    await db.execBatch(
      used.map((t) => ({ sql: 'UPDATE topics SET used_at = ?, used_save = ?, used_action = ? WHERE topic_id = ? AND used_at IS NULL', params: [a.now, a.save, a.action, t.topicId] })),
    );
  return used;
}

/** Gives topics back (the save refused the action). @see ADR-021 */
export async function returnTopics(db: SqlExecutor, topicIds: readonly number[]): Promise<void> {
  if (!topicIds.length) return;
  await db.execBatch(topicIds.map((id) => ({ sql: 'UPDATE topics SET used_at = NULL, used_save = NULL, used_action = NULL WHERE topic_id = ?', params: [id] })));
}
