/**
 * The pair word book in learning.db (ADR-021, docs/02 §10.12 の5, docs/08 §11, T15-07): the words
 * met in a character's scenes, with her line and the scene's title. Shared by every save, kept by
 * the character's content key; a newer scene writes over the same word.
 * @see docs/02_gdd.md §10.12, docs/08_data_model.md §11
 */
import type { SqlExecutor } from '../index.ts';

/** A word met with her: the item, her line and the scene. */
export interface PairWordEntry {
  readonly itemId: string;
  readonly line: string;
  readonly sceneTitle: string;
}

/** A row of the book, with the word's lemma and meanings. */
export interface PairWord extends PairWordEntry {
  readonly characterKey: string;
  readonly speaker: string;
  readonly lemma: string;
  readonly meanings: readonly string[];
  readonly seenAt: string;
}

/** Who said a word last, and how (shown after the word's card, instead of the example). */
export interface PairLine {
  readonly characterKey: string;
  readonly speaker: string;
  readonly line: string;
  readonly sceneTitle: string;
}

/**
 * Records words met in a scene with a character (only items learning.db holds; others are skipped).
 * @see docs/02 §10.12 の5
 */
export async function recordPairWords(
  db: SqlExecutor,
  a: { readonly characterKey: string; readonly speaker: string; readonly now: string; readonly words: readonly PairWordEntry[] },
): Promise<number> {
  const ids = [...new Set(a.words.map((w) => w.itemId))];
  if (!ids.length) return 0;
  const known = new Set(
    (await db.query(`SELECT item_id FROM vocab_items WHERE item_id IN (${ids.map(() => '?').join(', ')})`, ids)).map((r) => String(r['item_id'])),
  );
  const rows = a.words.filter((w, i) => known.has(w.itemId) && a.words.findIndex((x) => x.itemId === w.itemId) === i);
  if (!rows.length) return 0;
  await db.execBatch(
    rows.map((w) => ({
      sql: `INSERT INTO pair_words (character_key, item_id, speaker, line, scene_title, seen_at) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT (character_key, item_id) DO UPDATE SET speaker = excluded.speaker, line = excluded.line, scene_title = excluded.scene_title, seen_at = excluded.seen_at`,
      params: [a.characterKey, w.itemId, a.speaker, w.line, w.sceneTitle, a.now],
    })),
  );
  return rows.length;
}

/** A character's book, the newest first. @see docs/06 §4.21 */
export async function pairWordsOf(db: SqlExecutor, characterKey: string): Promise<PairWord[]> {
  const rows = await db.query(
    `SELECT p.character_key, p.item_id, p.speaker, p.line, p.scene_title, p.seen_at, v.lemma, v.meanings_ja_json
       FROM pair_words p JOIN vocab_items v ON v.item_id = p.item_id
      WHERE p.character_key = ? ORDER BY p.seen_at DESC, p.item_id`,
    [characterKey],
  );
  return rows.map((r) => ({
    characterKey: String(r['character_key']),
    itemId: String(r['item_id']),
    speaker: String(r['speaker']),
    line: String(r['line']),
    sceneTitle: String(r['scene_title']),
    seenAt: String(r['seen_at']),
    lemma: String(r['lemma']),
    meanings: JSON.parse(String(r['meanings_ja_json'] ?? '[]')) as string[],
  }));
}

/** Who said each word last (the latest scene when several characters did). */
export async function pairLines(db: SqlExecutor): Promise<Map<string, PairLine>> {
  const rows = await db.query('SELECT character_key, item_id, speaker, line, scene_title FROM pair_words ORDER BY seen_at, character_key');
  const out = new Map<string, PairLine>();
  for (const r of rows)
    out.set(String(r['item_id']), { characterKey: String(r['character_key']), speaker: String(r['speaker']), line: String(r['line']), sceneTitle: String(r['scene_title']) });
  return out;
}
