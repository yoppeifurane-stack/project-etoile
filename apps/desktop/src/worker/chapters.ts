/**
 * The expansion club's chapters in the worker (T19-02, docs/02 §17.1): what the save shows (the
 * wins, the wins over the rival, a playoff game, the Bowl), each chapter kept once in
 * `club_chapters`, the flag its entry event waits for, and the home's BIG ceremony once. The rival
 * is chosen once (`game_settings` `chapter.rival`). The conditions are core's pure functions.
 * @see docs/02_gdd.md §17.1
 */
import { chapterNumber, chooseRival, newChapters, type ChapterFacts, type ChapterId } from '@etoile/core';
import { leagueClubs, turnState, type SqlExecutor, type SqlStatement } from '@etoile/persistence';

/**
 * The flag each chapter's entry event waits for (`content/events/chapters.json`). The first and the
 * second open on events of their own (the opening, `match_28` 「はじめての勝利」).
 */
const ENTRY_FLAG: Partial<Readonly<Record<ChapterId, string>>> = {
  RIVAL: 'chapter_rival',
  PLAYOFF: 'chapter_playoff',
  BOWL: 'chapter_bowl',
};

const RIVAL_KEY = 'chapter.rival';

/**
 * The division's rival, chosen once and kept: the user's division's other club with the most wins
 * in the league's history (ties to the lower abbreviation).
 * @see docs/02 §17.1
 */
export async function rivalOf(db: SqlExecutor): Promise<string | undefined> {
  const [kept] = await db.query('SELECT value FROM game_settings WHERE key = ?', [RIVAL_KEY]);
  if (kept) return String(kept['value']);
  const clubs = await leagueClubs(db);
  const user = clubs.find((c) => c.user);
  if (!user) return undefined;
  const wins = new Map(
    (await db.query('SELECT t.abbr, SUM(h.wins) AS w FROM history_standings h JOIN teams t ON t.team_id = h.team_id GROUP BY t.abbr')).map((r) => [String(r['abbr']), Number(r['w'])]),
  );
  const rival = chooseRival(user, clubs.map((c) => ({ abbr: c.abbr, division: c.division, historyWins: wins.get(c.abbr) ?? 0 })));
  if (rival) await db.execBatch([{ sql: 'INSERT OR IGNORE INTO game_settings (key, value) VALUES (?, ?)', params: [RIVAL_KEY, rival] }]);
  return rival;
}

/** What the save shows of the club's story. */
async function chapterFacts(db: SqlExecutor, rival: string | undefined): Promise<ChapterFacts> {
  const user = '(SELECT team_id FROM teams WHERE is_user = 1)';
  const won = `m.status = 'FINAL' AND ((m.home_team_id = ${user} AND m.home_score > m.away_score) OR (m.away_team_id = ${user} AND m.away_score > m.home_score))`;
  const [r] = await db.query(
    `SELECT SUM(${won} AND m.kind <> 'PRESEASON') AS w,
            SUM(${won} AND m.kind <> 'PRESEASON' AND (m.home_team_id = (SELECT team_id FROM teams WHERE abbr = ?) OR m.away_team_id = (SELECT team_id FROM teams WHERE abbr = ?))) AS rw,
            SUM(m.kind = 'PLAYOFF') AS po,
            SUM(m.turn_code = 'PO4' AND ${won}) AS bowl
       FROM matches m WHERE m.home_team_id = ${user} OR m.away_team_id = ${user}`,
    [rival ?? '', rival ?? ''],
  );
  return { started: true, wins: Number(r?.['w'] ?? 0), rivalWins: Number(r?.['rw'] ?? 0), playoffs: Number(r?.['po'] ?? 0) > 0, bowl: Number(r?.['bowl'] ?? 0) > 0 };
}

/**
 * Keeps the chapters reached since the last look, each once, and raises its entry event's flag.
 * Called as each slot ends (before the next slot's scene is drawn). Returns the new ones.
 * @see docs/02 §17.1
 */
export async function settleChapters(db: SqlExecutor, date: string): Promise<ChapterId[]> {
  const kept = (await db.query('SELECT chapter FROM club_chapters')).map((r) => String(r['chapter']));
  const fresh = newChapters(await chapterFacts(db, await rivalOf(db)), kept);
  if (!fresh.length) return [];
  const year = (await turnState(db)).year;
  const out: SqlStatement[] = [];
  for (const c of fresh) {
    out.push({ sql: 'INSERT OR IGNORE INTO club_chapters (chapter, year, date) VALUES (?, ?, ?)', params: [c, year, date] });
    const flag = ENTRY_FLAG[c];
    if (flag) out.push({ sql: "INSERT OR IGNORE INTO story_flags (scope, flag, value) VALUES ('GLOBAL', ?, 1)", params: [flag] });
  }
  await db.execBatch(out);
  return fresh;
}

/** The chapter whose ceremony the home shows next (the earliest not yet seen), with its number. */
export async function chapterToShow(db: SqlExecutor): Promise<{ readonly id: ChapterId; readonly n: number } | undefined> {
  const rows = (await db.query('SELECT chapter FROM club_chapters WHERE shown = 0')).map((r) => String(r['chapter']) as ChapterId);
  const first = rows.sort((a, b) => chapterNumber(a) - chapterNumber(b))[0];
  return first ? { id: first, n: chapterNumber(first) } : undefined;
}

/** The chapter's ceremony seen. */
export async function chapterSeen(db: SqlExecutor, chapter: string): Promise<void> {
  await db.execBatch([{ sql: 'UPDATE club_chapters SET shown = 1 WHERE chapter = ?', params: [chapter] }]);
}
