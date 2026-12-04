/**
 * The tutorial's state (docs/02 §15, T7-04): which screens' guides the user has seen, kept in the
 * save (`game_settings`), and whether the guides are shown — in the first season, or after the user
 * asked to see them again (the settings).
 * @see docs/02_gdd.md §15
 */
import { turnState, type SqlExecutor } from '@etoile/persistence';
import type { TutorialData } from '../ipc/protocol.ts';

const SEEN = 'tutorial.seen';
const REPLAY = 'tutorial.replay';

async function read(db: SqlExecutor, key: string): Promise<string | undefined> {
  const [r] = await db.query('SELECT value FROM game_settings WHERE key = ?', [key]);
  return r ? String(r['value']) : undefined;
}

/** @see docs/02 §15 */
export async function tutorialData(db: SqlExecutor): Promise<TutorialData> {
  const st = await turnState(db);
  const seen = JSON.parse((await read(db, SEEN)) ?? '[]') as string[];
  return { active: st.year === st.firstYear || (await read(db, REPLAY)) === '1', seen };
}

/** A screen's guide was read (once: it is not shown again unless the user asks). */
export async function markSeen(db: SqlExecutor, screen: string): Promise<TutorialData> {
  const { seen } = await tutorialData(db);
  if (!seen.includes(screen))
    await db.execBatch([
      {
        sql: 'INSERT OR REPLACE INTO game_settings (key, value) VALUES (?, ?)',
        params: [SEEN, JSON.stringify([...seen, screen].sort())],
      },
    ]);
  return tutorialData(db);
}

/** 「チュートリアルをもう一度」: every guide again, after the first season too. */
export async function resetTutorial(db: SqlExecutor): Promise<TutorialData> {
  await db.execBatch([
    { sql: 'DELETE FROM game_settings WHERE key = ?', params: [SEEN] },
    {
      sql: 'INSERT OR REPLACE INTO game_settings (key, value) VALUES (?, ?)',
      params: [REPLAY, '1'],
    },
  ]);
  return tutorialData(db);
}
