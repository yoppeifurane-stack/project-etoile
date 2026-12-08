/**
 * The short talk without topics (T19-04, ADR-025 B, docs/02 §17.2): `relationship.json`
 * `shortTalk.perDay` an in-game day, counted in `game_settings` (`shortTalk.day`: the day and the
 * talks used on it). Its affinity is a part of a talk on a topic; no story or route chapter starts.
 * @see docs/02_gdd.md §17.2
 */
import type { SqlExecutor } from '@etoile/persistence';
import { content } from './content.ts';

const KEY = 'shortTalk.day';

/** The short talks left on `date` and the day's number. */
export async function shortTalksLeft(db: SqlExecutor, date: string): Promise<{ readonly left: number; readonly perDay: number }> {
  const perDay = content().relationship.shortTalk.perDay;
  const [r] = await db.query('SELECT value FROM game_settings WHERE key = ?', [KEY]);
  const [day, n] = String(r?.['value'] ?? '').split('|');
  const used = day === date ? Number(n ?? 0) : 0;
  return { left: Math.max(0, perDay - used), perDay };
}

/** Uses one of the day's short talks; throws when none is left. */
export async function useShortTalk(db: SqlExecutor, date: string): Promise<void> {
  const { left, perDay } = await shortTalksLeft(db, date);
  if (left <= 0) throw new Error('no short talk left today');
  await db.execBatch([{ sql: 'INSERT OR REPLACE INTO game_settings (key, value) VALUES (?, ?)', params: [KEY, `${date}|${perDay - left + 1}`] }]);
}

/** A short talk's plain affinity: a part of a talk's (`talkBase`), rounded down, at least 1. */
export function shortTalkPoints(): number {
  const rel = content().relationship;
  return Math.max(1, Math.floor(rel.talkBase * rel.shortTalk.affinityFactor));
}
