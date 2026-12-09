/**
 * Watching a game (T3-09c): the jobs on the browser store. The first half, then the second half
 * with or without a halftime change; the game and the week are saved.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { seasonMatches } from '@etoile/persistence';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import type { JobResult, WorkerJob } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { mainIdsOf } from './match.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

async function newGame() {
  const store = browserSaveStore(await sqlJs);
  const db = store.executor;
  await runJob(
    { kind: 'newGame', masterSeed: '20270301', difficulty: 'VETERAN', now: '2027-03-01T10:00:00Z' },
    db,
  );
  const run = <K extends WorkerJob['kind']>(job: Extract<WorkerJob, { kind: K }>) =>
    runJob(job, db) as Promise<Extract<JobResult, { kind: K }>>;
  return { db, run };
}

describe('match viewer jobs (T3-09c)', () => {
  it('first half to halftime, then the second half; the week is played and saved', async () => {
    const { db, run } = await newGame();
    const start = (await run({ kind: 'matchStart' })).data;
    expect(start.plays.length).toBeGreaterThan(40);
    expect(start.plays.every((p) => p.period <= 2)).toBe(true);
    expect(start.halftime.oppDefense.coverages.length).toBeGreaterThan(0);
    // 「なぜ？」 never shows penalty checks.
    const shown = start.plays.flatMap((p) => p.checks.map((c) => c.check));
    expect(shown).not.toContain('falseStart');
    expect(start.plays.some((p) => p.decisive)).toBe(true);
    const fin = (await run({ kind: 'matchFinish' })).data;
    expect(fin.plays[0]!.period).toBeGreaterThanOrEqual(3);
    const last = fin.plays.at(-1)!;
    expect(fin.final).toEqual(last.score);
    const games = await seasonMatches(db);
    const mine = games.find((g) => g.id === start.matchId)!;
    expect(mine.status).toBe('FINAL');
    expect([mine.homeScore, mine.awayScore]).toEqual([fin.final.home, fin.final.away]);
    const week = games.filter((g) => g.turnCode === start.turnCode);
    expect(week.every((g) => g.status === 'FINAL')).toBe(true);
    expect(fin.others.length).toBe(week.length - 1);
    const [n] = await db.query('SELECT COUNT(*) AS n FROM match_plays WHERE match_id = ?', [
      start.matchId,
    ]);
    expect(Number(n!['n'])).toBe(start.plays.length + fin.plays.length);
    // T12-06: both clubs' faces (the ability cut-in) and the MVP — the winner's player with the most EPA.
    expect(Object.keys(start.faces).length).toBeGreaterThan(90);
    for (const a of [...start.plays, ...fin.plays].flatMap((p) => p.abilities)) expect(start.faces[a.playerId]).toBeTruthy();
    const mvp = fin.mvp!;
    const winner = fin.final.home > fin.final.away ? 'HOME' : fin.final.away > fin.final.home ? 'AWAY' : start.userSide;
    expect(mvp.side).toBe(winner);
    const abbr = winner === 'HOME' ? start.home.abbr : start.away.abbr;
    // Among those with a line of their own (T12-11: not a center with no numbers), the most EPA.
    const [best] = await db.query(
      `SELECT MAX(s.epa) AS epa FROM match_player_stats s JOIN teams t ON t.team_id = s.team_id
        WHERE s.match_id = ? AND t.abbr = ? AND (s.pass_att + s.rush_att + s.rec + s.tackles + s.sacks + s.ints + s.def_td + s.fg_made) > 0`,
      [start.matchId, abbr],
    );
    const [mvpRow] = await db.query(`SELECT epa FROM match_player_stats WHERE match_id = ? AND player_id = ?`, [start.matchId, mvp.playerId]);
    expect(Number(mvpRow!['epa'])).toBe(Number(best!['epa']));
    expect(Object.values(mvp.line).some((v) => v > 0)).toBe(true);
    expect(['PASS', 'RUSH', 'REC', 'DEF', 'KICK']).toContain(mvp.kind);
    expect(mvp.portrait.seed).toBeTypeOf('number');
    // The schedule and the result screen (T3-10).
    const sched = (await run({ kind: 'schedule' })).data;
    const row = sched.games.find((g) => g.id === start.matchId)!;
    expect(row.status).toBe('FINAL');
    expect(sched.games.filter((g) => g.status === 'FINAL')).toHaveLength(1);
    const rep = (await run({ kind: 'matchReport', matchId: start.matchId })).data;
    expect(rep.score).toEqual(fin.final);
    expect(rep.userSide).toBe(start.userSide);
    expect(rep.teams.HOME.points).toBe(fin.final.home);
    expect(rep.drives.length).toBeGreaterThan(10);
    expect(rep.keyPlays.length).toBeGreaterThan(3);
    expect(rep.keyPlays.every((p) => p.key)).toBe(true);
    expect(rep.reasons.length).toBeGreaterThan(0);
    expect(rep.players.filter((p) => p.stats.pass_att > 0).length).toBeGreaterThanOrEqual(2);
    // Another game of the week: statistics and drives, no plays.
    const other = (await seasonMatches(db)).find(
      (g) => g.turnCode === start.turnCode && g.id !== start.matchId,
    )!;
    const o = (await run({ kind: 'matchReport', matchId: other.id })).data;
    expect(o.userSide).toBeUndefined();
    expect(o.keyPlays).toHaveLength(0);
    expect(o.drives.length).toBeGreaterThan(10);
    expect(o.players.length).toBeGreaterThan(30);
  }, 60_000);

  it('a lost halftime replays the same first half; a halftime change changes the second half', async () => {
    const a = await newGame();
    const b = await newGame();
    const sa = (await a.run({ kind: 'matchStart' })).data;
    const sb = (await b.run({ kind: 'matchStart' })).data;
    expect(sb.plays.map((p) => p.text)).toEqual(sa.plays.map((p) => p.text));
    // Game a: no change. Game b: all-out blitz and a pass-heavy plan. The worker keeps one game at
    // halftime, so finishing a clears it and b is replayed from its seed (the lost-halftime path).
    const fa = (await a.run({ kind: 'matchFinish' })).data;
    const p = sb.halftime.plan;
    const fb = (
      await b.run({
        kind: 'matchFinish',
        plan: {
          ...p,
          plan: { ...p.plan, passRatio: 70 },
          defensePlan: { ...p.defensePlan, blitzRate: 0.5 },
        },
      })
    ).data;
    expect(fb.plays.map((x) => x.text)).not.toEqual(fa.plays.map((x) => x.text));
  }, 60_000);
});

describe('見どころ (T20-02)', () => {
  it('every score but the try and every turnover is a highlight; a game has a handful, the same for the same save', { timeout: 120_000 }, async () => {
    const { run } = await newGame();
    const a = (await run({ kind: 'matchStart' })).data;
    const b = (await run({ kind: 'matchFinish' })).data;
    const plays = [...a.plays, ...b.plays];
    for (const p of plays) {
      if (p.scoreType && !['PAT', 'TWO_POINT', 'DEFENSIVE_TWO_POINT'].includes(p.scoreType)) expect(p.highlight).toBe('SCORE');
      if (p.turnover === 'INTERCEPTION' || p.turnover === 'FUMBLE') expect(p.highlight).toBeDefined();
    }
    const n = plays.filter((p) => p.highlight).length;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(plays.length / 3);
    const again = await newGame();
    expect((await again.run({ kind: 'matchStart' })).data.plays.map((p) => p.highlight)).toEqual(a.plays.map((p) => p.highlight));
  });
});

describe('the cut-in and the MVP (T20-04)', () => {
  it("a star is a main character of the user club who made a big play; a main MVP has her own line", { timeout: 120_000 }, async () => {
    const { run, db } = await newGame();
    const mains = await mainIdsOf(db);
    const a = (await run({ kind: 'matchStart' })).data;
    const b = (await run({ kind: 'matchFinish' })).data;
    const plays = [...a.plays, ...b.plays];
    for (const p of plays.filter((x) => x.star)) {
      expect(mains.has(p.star!.playerId)).toBe(true);
      // Her content key names her cut-in voice (T21-04).
      expect(p.star!.contentKey).toBe(mains.get(p.star!.playerId));
      expect(p.highlight).toBeDefined();
      expect(p.scoreType === 'TOUCHDOWN' || p.result === 'SACK' || p.result === 'INTERCEPTION' || p.yards >= content().matchHighlights.bigYards).toBe(true);
    }
    // A MAIN highlight is always a star's play.
    for (const p of plays.filter((x) => x.highlight === 'MAIN')) expect(p.star).toBeDefined();
    if (b.mvp?.main) expect(Object.values(content().matchdayLines.mvp).flat()).toContain(b.mvp.say);
    else expect(b.mvp?.say).toBeUndefined();
    // Who says the win's voice (T21-04): the main MVP, else one of the user club's mains.
    if (b.mvp?.main) expect(b.voiceKey).toBe(b.mvp.contentKey);
    else if (mains.size > 0) expect([...mains.values()]).toContain(b.voiceKey);
  });
});
