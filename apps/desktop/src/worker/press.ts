/**
 * The press conference after the club's game (T15-09, ADR-021, docs/02 §10.12 の7): the last
 * game of the season or the playoffs (not the preseason) not held yet; French questions (1 by default, 3 in the settings, T20-04) from
 * `content/press.json` by the result and the game's standout player; each has one answer that fits
 * (scored here, objectively). The right answers raise the club's popularity (once a game); a
 * skipped one gives nothing and costs nothing.
 * @see docs/02_gdd.md §10.12
 */
import { hash64, parseSeed } from '@etoile/engine';
import { turnState, type SqlExecutor } from '@etoile/persistence';
import type { PressQuestion } from '@etoile/content';
import type { PressResult, PressView } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { calendarData, setting } from './day.ts';

const unit = (seed: bigint, ...parts: readonly (string | number)[]) => Number(hash64(seed, 'press', ...parts) % 1000000n) / 1000000;

/** The club's last game of the season or the playoffs, if its conference is not held yet. */
async function lastGame(db: SqlExecutor) {
  const [m] = await db.query(
    `SELECT m.match_id, m.home_team_id, m.away_team_id, m.home_score, m.away_score, t.team_id AS me
       FROM matches m JOIN teams t ON t.is_user = 1 AND t.team_id IN (m.home_team_id, m.away_team_id)
      WHERE m.status = 'FINAL' AND (m.turn_code LIKE 'W%' OR m.turn_code LIKE 'PO%')
      ORDER BY m.season_id DESC, m.match_id DESC LIMIT 1`,
  );
  if (!m) return undefined;
  const id = Number(m['match_id']);
  const [held] = await db.query('SELECT 1 AS x FROM press_conferences WHERE match_id = ?', [id]);
  if (held) return undefined;
  const home = Number(m['home_team_id']) === Number(m['me']);
  const mine = Number(home ? m['home_score'] : m['away_score']);
  const theirs = Number(home ? m['away_score'] : m['home_score']);
  const oppId = Number(home ? m['away_team_id'] : m['home_team_id']);
  return { id, me: Number(m['me']), mine, theirs, oppId };
}

/** The questions of a game, drawn by the save's seed and the game (the same each time it is opened). */
function draw(seed: bigint, matchId: number, result: 'WIN' | 'LOSS' | 'TIE', withPlayer: boolean, count: number): PressQuestion[] {
  const qs = content().press.questions;
  const fits = (q: PressQuestion) => q.when === result || q.when === 'ANY';
  const order = (list: readonly PressQuestion[], tag: string) => [...list].map((q) => ({ q, k: unit(seed, matchId, tag, q.id) })).sort((a, b) => a.k - b.k).map((x) => x.q);
  const own = order(qs.filter((q) => !q.player && q.when === result), 'own');
  const general = order(qs.filter((q) => !q.player && fits(q)), 'general');
  const player = withPlayer ? order(qs.filter((q) => q.player && fits(q)), 'player') : [];
  const out: PressQuestion[] = [];
  const take = (q: PressQuestion | undefined) => q && !out.includes(q) && out.push(q);
  take(own[0]);
  take(player[0]);
  for (const q of general) if (out.length < count) take(q);
  return out.slice(0, count);
}

/** The conference waiting on the home, if any. @see docs/02 §10.12 の7 */
export async function pressView(db: SqlExecutor): Promise<PressView | undefined> {
  const g = await lastGame(db);
  if (!g) return undefined;
  const result = g.mine > g.theirs ? 'WIN' : g.mine < g.theirs ? 'LOSS' : 'TIE';
  const [opp] = await db.query('SELECT city, nickname FROM teams WHERE team_id = ?', [g.oppId]);
  const opponent = opp ? `${String(opp['city'])} ${String(opp['nickname'])}` : '';
  // The game's standout player of the club: the best EPA, a unique character's nickname first.
  const [star] = await db.query(
    `SELECT s.player_id, p.first_name, c.content_key FROM match_player_stats s JOIN players p ON p.player_id = s.player_id
       LEFT JOIN characters c ON c.player_id = s.player_id
      WHERE s.match_id = ? AND s.team_id = ? ORDER BY s.epa DESC, s.player_id LIMIT 1`,
    [g.id, g.me],
  );
  // Her French first name (the reporter speaks French; a character's Japanese nickname is not used).
  const player = star ? String(star['first_name']) : '';
  const score = `${g.mine}-${g.theirs}`;
  const fill = (s: string) => s.replaceAll('{opp}', opponent).replaceAll('{player}', player).replaceAll('{score}', score);
  const seed = parseSeed((await turnState(db)).masterSeed);
  // One question by default (T20-04); three in the settings. The scoring is the same.
  const count = (await setting(db, 'pressQuestions')) === '3' ? 3 : 1;
  const questions = draw(seed, g.id, result, Boolean(star), count).map((q) => ({
    id: q.id,
    textFr: fill(q.textFr),
    textJa: fill(q.textJa),
    answers: q.answers
      .map((a, index) => ({ index, textFr: fill(a.textFr), textJa: fill(a.textJa), right: a.right === true, k: unit(seed, g.id, q.id, index) }))
      .sort((a, b) => a.k - b.k)
      .map(({ k: _k, ...a }) => a),
  }));
  return { matchId: g.id, result, opponent, score, questions, popularity: content().press.popularity };
}

/**
 * Holds the conference: `answers` the content index chosen for each question, scored here; the
 * popularity by the right answers (at most 100, like the fan event). Once a game.
 * @see docs/02 §10.12 の7
 */
export async function answerPress(db: SqlExecutor, matchId: number, answers: readonly number[]): Promise<PressResult> {
  const v = await pressView(db);
  if (!v || v.matchId !== matchId) throw new Error(`no press conference for ${matchId}`);
  const correct = v.questions.filter((q, i) => q.answers.find((a) => a.index === answers[i])?.right === true).length;
  const popularity = v.popularity[correct] ?? 0;
  const cal = await calendarData(db);
  await db.execBatch([
    { sql: 'INSERT INTO press_conferences (match_id, date, correct, popularity, skipped) VALUES (?, ?, ?, ?, 0)', params: [matchId, cal.date, correct, popularity] },
    { sql: 'UPDATE teams SET popularity = MIN(100, popularity + ?) WHERE is_user = 1', params: [popularity] },
  ]);
  return { correct, popularity };
}

/** Skips it: nothing given, nothing lost; it is not offered again. */
export async function skipPress(db: SqlExecutor, matchId: number): Promise<void> {
  const v = await pressView(db);
  if (!v || v.matchId !== matchId) return;
  const cal = await calendarData(db);
  await db.execBatch([{ sql: 'INSERT INTO press_conferences (match_id, date, skipped) VALUES (?, ?, 1)', params: [matchId, cal.date] }]);
}
