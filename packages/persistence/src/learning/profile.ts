/**
 * learning.db's profile for the learning screen (ADR-016, T12-07): the learning partner (a main
 * character by content id, shared by every save), the words learned for the French rank, and the
 * rank last shown (a rank-up is shown once).
 * @see docs/02_gdd.md §10.10, docs/08_data_model.md §11
 */
import { CARD_STATES, type Cefr, type RankConfig } from '@etoile/learning';
import type { SqlExecutor } from '../index.ts';

/** What 「なし」 is stored as (T17-07): a NULL is "never chosen" (Eva is named then, docs/06 §4.15). */
export const NO_PARTNER = '-';

/** The learning partner's content id (`learning_profile.partner_character_key`), if any (「なし」: null). */
export async function partnerKey(db: SqlExecutor): Promise<string | null> {
  const [r] = await db.query('SELECT partner_character_key FROM learning_profile WHERE id = 1');
  const v = r?.['partner_character_key'];
  return v === null || v === undefined || v === '' || v === NO_PARTNER ? null : String(v);
}

/** Whether a partner (or 「なし」) was ever chosen (T17-07: never, and the app names Eva). */
export async function partnerChosen(db: SqlExecutor): Promise<boolean> {
  const [r] = await db.query('SELECT partner_character_key FROM learning_profile WHERE id = 1');
  const v = r?.['partner_character_key'];
  return v !== null && v !== undefined && v !== '';
}

/** Names the learning partner (a main character's content id; null: 「なし」, kept as chosen). */
export async function setPartnerKey(db: SqlExecutor, key: string | null): Promise<void> {
  await db.execBatch([{ sql: 'UPDATE learning_profile SET partner_character_key = ? WHERE id = 1', params: [key ?? NO_PARTNER] }]);
}

/**
 * The words learned (docs/02 §10.10): recognition cards in the Review state with at least the
 * rank's stability, in every deck (switching a deck off does not lower the rank), not suspended.
 */
export async function learnedWords(db: SqlExecutor, cfg: RankConfig): Promise<number> {
  const [r] = await db.query(
    `SELECT COUNT(*) AS n FROM vocab_cards WHERE mode = 'RECOG' AND suspended = 0 AND state = ? AND stability >= ?`,
    [CARD_STATES.REVIEW, cfg.learned.minStabilityDays],
  );
  return Number(r?.['n'] ?? 0);
}

/**
 * The words of a deck learned (as `learnedWords` counts them): their item ids. The Paris map (T15-06).
 * @see docs/02 §10.12 の4
 */
export async function learnedOfDeck(db: SqlExecutor, deckId: string, cfg: RankConfig): Promise<Set<string>> {
  const rows = await db.query(
    `SELECT c.item_id FROM vocab_cards c JOIN vocab_items i ON i.item_id = c.item_id
      WHERE i.deck_id = ? AND c.mode = 'RECOG' AND c.suspended = 0 AND c.state = ? AND c.stability >= ?`,
    [deckId, CARD_STATES.REVIEW, cfg.learned.minStabilityDays],
  );
  return new Set(rows.map((r) => String(r['item_id'])));
}

/** The rank last shown (null: never). */
export async function rankSeen(db: SqlExecutor): Promise<Cefr | null> {
  const [r] = await db.query('SELECT french_rank_seen FROM learning_profile WHERE id = 1');
  const v = r?.['french_rank_seen'];
  return v === null || v === undefined ? null : (String(v) as Cefr);
}

export async function setRankSeen(db: SqlExecutor, cefr: Cefr): Promise<void> {
  await db.execBatch([{ sql: 'UPDATE learning_profile SET french_rank_seen = ? WHERE id = 1', params: [cefr] }]);
}
