/**
 * The year by the day (T6-03): the save starts in late February, a day off and a night take an
 * action, 「次の予定へ」 stops at decisions and game days, the preseason games are exhibitions, and a
 * day that is not a turn's boundary is fast.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import { mergeDays } from './day.ts';
import type { JobResult, WorkerJob } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

async function newGame() {
  const store = browserSaveStore(await sqlJs);
  const db = store.executor;
  await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
  const run = async <K extends WorkerJob['kind']>(job: Extract<WorkerJob, { kind: K }>) => {
    await new Promise((r) => setTimeout(r, 0));
    return (await runJob(job, db)) as Extract<JobResult, { kind: K }>;
  };
  return { db, run };
}

describe('the year by the day (T6-03)', () => {
  it('starts in late February; days off and nights take an action; an ordinary day is fast', { timeout: 120_000 }, async () => {
    const { db, run } = await newGame();
    const c0 = (await run({ kind: 'calendar' })).data;
    expect(c0).toMatchObject({ turnCode: 'O1', slot: 'DAY', kind: 'OFF', actionSlot: true, year: 2027 });
    expect(c0.date >= '2027-02-19' && c0.date <= '2027-02-25').toBe(true);
    // T6-04: the sky and the time, for display, the same each time it is asked.
    expect(['clear', 'rain', 'snow', 'fog']).toContain(c0.weather);
    expect(c0).toMatchObject({ time: 'day', place: 'PCE', away: false });
    expect((await run({ kind: 'calendar' })).data.weather).toBe(c0.weather);
    const d1 = (await run({ kind: 'advanceDay', action: 'TALK' })).data;
    expect(d1.calendar).toMatchObject({ date: c0.date, slot: 'NIGHT' });
    const [log] = await db.query('SELECT action FROM day_log WHERE date = ? AND slot = ?', [c0.date, 'DAY']);
    expect(log!['action']).toBe('TALK');
    // Days inside a turn: only the calendar moves.
    const times: number[] = [];
    for (let i = 0; i < 6; i++) {
      const t0 = performance.now();
      const d = (await run({ kind: 'advanceDay' })).data;
      times.push(performance.now() - t0);
      expect(d.turn).toBeUndefined();
    }
    times.sort((a, b) => a - b);
    expect(times[Math.floor(times.length / 2)]!).toBeLessThan(100);
  });

  it('「次の予定へ」 through the off-season, three preseason games, the game days, into the next year', { timeout: 900_000 }, async () => {
    const { db, run } = await newGame();
    await run({ kind: 'setSetting', key: 'passGameDays', value: '0' });
    const seen: string[] = [];
    let gameDayStops = 0;
    let preseasonStops = 0;
    let practiceStops = 0;
    for (let i = 0; i < 200; i++) {
      const d = (await run({ kind: 'nextStop' })).data;
      const c = d.calendar;
      // T12-05: the practice days' rises come back with the stop, already in the save
      if (d.practice?.length) {
        practiceStops++;
        const u = d.practice[0]!.ups[0]!;
        const [a] = await db.query(`SELECT ${u.key} AS v FROM player_attributes WHERE player_id = ?`, [d.practice[0]!.playerId]);
        expect(Number(a!['v'])).toBeGreaterThanOrEqual(u.to);
        expect(u.to).toBeGreaterThan(u.from);
        // T12-13: the day(s)' summary for the result panel
        expect(d.practiceDay!.dates.length).toBeGreaterThan(0);
        expect(d.practiceDay!.levelTo).toBeGreaterThanOrEqual(d.practiceDay!.levelFrom);
        expect(d.practiceDay!.stamina).toBeGreaterThanOrEqual(0);
        expect(d.practiceDay!.stamina).toBeLessThanOrEqual(100);
      }
      seen.push(`${c.turnCode}:${c.kind}`);
      if (c.kind === 'GAME' && c.game?.today) {
        gameDayStops++;
        expect(c.game.played).toBe(false);
      }
      if (c.kind === 'PRESEASON_GAME') preseasonStops++;
      if (c.year === 2028 && c.turnCode === 'O1') break;
    }
    expect(seen).toContain('O6:OFF');
    expect(preseasonStops).toBe(3);
    expect(practiceStops).toBeGreaterThan(10);
    // The user's games (17 + playoffs if any) each stopped on its day.
    expect(gameDayStops).toBeGreaterThanOrEqual(17);
    const pre = await db.query('SELECT game_no, user_score, opponent_score FROM preseason_games WHERE year = 2027 ORDER BY game_no');
    expect(pre).toHaveLength(3);
    // Exhibitions: not in the matches, so not in the standings or the stats.
    const [m] = await db.query("SELECT COUNT(*) AS n FROM matches WHERE season_id = 1 AND kind = 'REGULAR'");
    expect(Number(m!['n'])).toBe(272);
    // The expansion club picked first in its first draft.
    const [first] = await db.query(
      `SELECT t.is_user FROM draft_picks d JOIN teams t ON t.team_id = d.original_team_id WHERE d.year = 2027 AND d.round = 1 ORDER BY d.pick_no LIMIT 1`,
    );
    expect(Number(first!['is_user'])).toBe(1);
  });
  it('several practice days in one stop: every date, the first unit and level, the last stamina (T12-13)', () => {
    const a = { dates: ['2027-09-14'], unit: 'PASS_GAME' as const, levelFrom: 2, levelTo: 2, stamina: 80 };
    expect(mergeDays(undefined, a)).toBe(a);
    expect(mergeDays(a, { dates: ['2027-09-15'], unit: 'PASS_GAME', levelFrom: 2, levelTo: 3, stamina: 74 })).toEqual({
      dates: ['2027-09-14', '2027-09-15'], unit: 'PASS_GAME', levelFrom: 2, levelTo: 3, stamina: 74,
    }); // prettier-ignore
    expect(mergeDays(a, { dates: ['2027-09-21'], unit: 'REST', levelFrom: 1, levelTo: 1, stamina: 90 }).levelTo).toBe(2);
  });
});
