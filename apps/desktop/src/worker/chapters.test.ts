/** T19-02: the club's chapters in a save — the rival from the division, each chapter once, the entry event's flag. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { leagueClubs } from '@etoile/persistence';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import { chapterSeen, chapterToShow, rivalOf, settleChapters } from './chapters.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

async function newGame() {
  const store = browserSaveStore(await sqlJs);
  const db = store.executor;
  await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'VETERAN', now: '2027-03-01T10:00:00Z' }, db);
  return db;
}

describe('the chapters in a save (T19-02)', () => {
  it('the rival is a club of the division, chosen once; the first chapter at the start; a win over the rival opens two, each once', { timeout: 120_000 }, async () => {
    const db = await newGame();
    const clubs = await leagueClubs(db);
    const user = clubs.find((c) => c.user)!;
    const rival = (await rivalOf(db))!;
    expect(clubs.find((c) => c.abbr === rival)!.division).toBe(user.division);
    expect(await rivalOf(db)).toBe(rival);
    expect(await settleChapters(db, '2027-03-01')).toEqual(['OPENING']);
    expect(await settleChapters(db, '2027-03-02')).toEqual([]);
    expect(await chapterToShow(db)).toEqual({ id: 'OPENING', n: 1 });
    await chapterSeen(db, 'OPENING');
    expect(await chapterToShow(db)).toBeUndefined();
    // A regular-season game against the rival, won.
    const [m] = await db.query(
      `SELECT m.match_id, m.home_team_id = u.team_id AS home FROM matches m JOIN teams u ON u.is_user = 1 JOIN teams r ON r.abbr = ?
        WHERE m.kind = 'REGULAR' AND ((m.home_team_id = u.team_id AND m.away_team_id = r.team_id) OR (m.away_team_id = u.team_id AND m.home_team_id = r.team_id)) ORDER BY m.match_id LIMIT 1`,
      [rival],
    );
    const home = Number(m!['home']) === 1;
    await db.execBatch([{ sql: "UPDATE matches SET status = 'FINAL', home_score = ?, away_score = ? WHERE match_id = ?", params: [home ? 24 : 10, home ? 10 : 24, Number(m!['match_id'])] }]);
    expect(await settleChapters(db, '2027-09-12')).toEqual(['FIRST_WIN', 'RIVAL']);
    expect(await settleChapters(db, '2027-09-13')).toEqual([]);
    const flags = (await db.query("SELECT flag FROM story_flags WHERE scope = 'GLOBAL' AND flag LIKE 'chapter_%' ORDER BY flag")).map((r) => r['flag']);
    expect(flags).toEqual(['chapter_rival']);
    expect(await chapterToShow(db)).toEqual({ id: 'FIRST_WIN', n: 2 });
    // The memorial slot of the chapters with a picture of their own (the first and the third).
    await runJob({ kind: 'advanceDay' }, db);
    const keys = (await db.query("SELECT memorial_key FROM memorial_art WHERE memorial_key LIKE 'CHAPTER:%' ORDER BY memorial_key")).map((r) => r['memorial_key']);
    expect(keys).toEqual(['CHAPTER:OPENING', 'CHAPTER:RIVAL']);
  });
});
