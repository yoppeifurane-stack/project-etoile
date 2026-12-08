/** T15-09: the press conference after the club's game (docs/02 §10.12 の7). */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import { afterGameOf } from './stage.ts';
import { content } from './content.ts';
import type { PressResult, StageData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

/** Marks the club's next regular-season game as played (`mine`-`theirs`), the given player its best. */
async function played(db: Awaited<ReturnType<typeof browserSaveStore>>['executor'], mine: number, theirs: number, preseason = false) {
  const [m] = await db.query(
    `SELECT m.match_id, m.home_team_id, t.team_id AS me FROM matches m JOIN teams t ON t.is_user = 1 AND t.team_id IN (m.home_team_id, m.away_team_id)
      WHERE m.status <> 'FINAL' AND m.turn_code LIKE 'W%' ORDER BY m.match_id LIMIT 1`,
  );
  const id = Number(m!['match_id']);
  const home = Number(m!['home_team_id']) === Number(m!['me']);
  const [p] = await db.query("SELECT player_id FROM players WHERE team_id = ? AND status = 'ACTIVE' ORDER BY player_id LIMIT 1", [Number(m!['me'])]);
  await db.execBatch([
    { sql: "UPDATE matches SET status = 'FINAL', home_score = ?, away_score = ? WHERE match_id = ?", params: [home ? mine : theirs, home ? theirs : mine, id] },
    // A preseason game (none is scheduled at the start of a save): the same row, as one.
    ...(preseason ? [{ sql: "UPDATE matches SET turn_code = 'P2', kind = 'PRESEASON' WHERE match_id = ?", params: [id] }] : []),
    { sql: 'INSERT INTO match_player_stats (match_id, player_id, team_id, epa) VALUES (?, ?, ?, 9)', params: [id, Number(p!['player_id']), Number(m!['me'])] },
  ]);
  return id;
}

describe('the press conference (T15-09)', () => {
  it('after a game: three questions on the result and her, one fitting answer each; the right ones raise popularity, once', { timeout: 120_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270909', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const stage = async () => ((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data;
    expect((await stage()).press).toBeUndefined();
    // Three questions in the settings (T20-04: one by default, tested below).
    await runJob({ kind: 'setSetting', key: 'pressQuestions', value: '3' }, db);
    // A preseason game is not asked about.
    await played(db, 20, 10, true);
    expect((await stage()).press).toBeUndefined();
    const id = await played(db, 27, 13);
    const press = (await stage()).press!;
    expect(press.matchId).toBe(id);
    expect(press.result).toBe('WIN');
    expect(press.score).toBe('27-13');
    expect(press.questions).toHaveLength(3);
    const ids = content().press.questions;
    for (const q of press.questions) {
      expect(q.answers.filter((a) => a.right)).toHaveLength(1);
      expect(['WIN', 'ANY']).toContain(ids.find((x) => x.id === q.id)!.when);
      expect(q.textFr).not.toMatch(/\{[a-z]+\}/);
    }
    expect(press.questions.some((q) => ids.find((x) => x.id === q.id)!.player)).toBe(true);
    // The same questions each time it is opened.
    expect((await stage()).press).toEqual(press);
    const [before] = await db.query('SELECT popularity FROM teams WHERE is_user = 1');
    const r = ((await runJob({ kind: 'answerPress', matchId: id, answers: press.questions.map((q) => q.answers.find((a) => a.right)!.index) }, db)) as { data: PressResult }).data;
    expect(r).toEqual({ correct: 3, popularity: content().press.popularity[3] });
    const [after] = await db.query('SELECT popularity FROM teams WHERE is_user = 1');
    expect(Number(after!['popularity'])).toBe(Math.min(100, Number(before!['popularity']) + r.popularity));
    expect((await stage()).press).toBeUndefined();
    await expect(runJob({ kind: 'answerPress', matchId: id, answers: [0, 0, 0] }, db)).rejects.toThrow();

    // A loss, all wrong: nothing; a skip: nothing either, and it is not offered again.
    // T20-04: the default is one question; the scoring and the popularity are the same table.
    await runJob({ kind: 'setSetting', key: 'pressQuestions', value: '1' }, db);
    const loss = await played(db, 3, 30);
    const p2 = (await stage()).press!;
    expect(p2.result).toBe('LOSS');
    expect(p2.questions).toHaveLength(1);
    const wrong = ((await runJob({ kind: 'answerPress', matchId: loss, answers: p2.questions.map((q) => q.answers.find((a) => !a.right)!.index) }, db)) as { data: PressResult }).data;
    expect(wrong).toEqual({ correct: 0, popularity: 0 });
    const tie = await played(db, 17, 17);
    expect((await stage()).press?.result).toBe('TIE');
    const [b2] = await db.query('SELECT popularity FROM teams WHERE is_user = 1');
    await runJob({ kind: 'skipPress', matchId: tie }, db);
    expect((await stage()).press).toBeUndefined();
    const [a2] = await db.query('SELECT popularity FROM teams WHERE is_user = 1');
    expect(a2!['popularity']).toBe(b2!['popularity']);
  });
});

describe('the night after the game (T20-04)', () => {
  it("that night only: the result and the opponent's nickname; the stage's place by the result", { timeout: 120_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270909', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const id = await played(db, 10, 24);
    const [m] = await db.query('SELECT turn_code FROM matches WHERE match_id = ?', [id]);
    const cal = (await runJob({ kind: 'stage' }, db) as { data: StageData }).data.calendar;
    const night = { ...cal, turnCode: String(m!['turn_code']), slot: 'NIGHT' as const, game: { date: cal.date, opponent: 'X', home: true, played: true, today: true } };
    const after = await afterGameOf(db, night);
    expect(after?.result).toBe('LOSS');
    expect(after?.opponent).toMatch(/\S/);
    expect(await afterGameOf(db, { ...night, slot: 'DAY' })).toBeUndefined();
    expect(await afterGameOf(db, { ...night, game: { ...night.game, today: false } })).toBeUndefined();
  });
});
