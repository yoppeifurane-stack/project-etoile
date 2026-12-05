/**
 * `pnpm year-bench` (T7-02, docs/07 §10): the time to send one in-game year with 「次の予定へ」
 * (the same worker code over sql.js as the app, the games on a pool of threads), and where it goes:
 * the games, the SQL (the slowest statements), the rest of the worker's own code (the AI GM, growth,
 * the calendar). The events are answered with their first choice; game days are passed.
 * Run with vite-node (the worker's content is bundled by Vite):
 *   pnpm year-bench [--years 1] [--seed 20270301] [--workers N] [--load league.db] [--top 15] [--store sqljs|file] [--team]
 * `--team` prints the user's club at every new year (ADR-010: how the young club grows): the last
 * season's record, the TSI and its rank, the mean OVR of the best 24 and of the roster, the mean age.
 * `--load` starts from a saved league (e.g. a league-sim `--save` of year 20) to see how a long game slows.
 * `--store file` runs the SQL on a database file (node:sqlite, WAL, as the app's Rust store opens it)
 * and passes every query and result through JSON, like the app's IPC; `sqljs` (the default) is the
 * browser preview's in-memory store.
 * @see docs/07_tech_architecture.md §10
 */
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { nodeSqliteExecutor } from '@etoile/persistence/node';
import initSqlJs from 'sql.js';
import type { MatchSetup } from '@etoile/engine';
import { cachedReads, leagueClubs, loadLeagueRows, loadTeam, migrate, type SqlStatement } from '@etoile/persistence';
import { ovr } from '@etoile/core';
import { teamStrength } from '@etoile/engine';
import { createMatchPool, defaultWorkers } from '../../../../tools/lib/match-pool.ts';
import { arg, intArg } from '../../../../tools/lib/cli.ts';
import type { DashboardData, DayData, RosterData, StageData } from '../ipc/protocol.ts';
import { sqlJsExecutor } from '../save-slots/browser-store.ts';
import { content } from '../worker/content.ts';
import { setAutopilot } from '../worker/contracts.ts';
import { runJob } from '../worker/jobs.ts';
import { setMatchSimulator } from '../worker/match.ts';

const years = intArg('years', 1);
const seed = arg('seed', '20270301');
const workers = intArg('workers', defaultWorkers());
const top = intArg('top', 15);
const loadPath = arg('load', '');
const store = arg('store', 'sqljs');
const team = process.argv.includes('--team');
if (store !== 'sqljs' && store !== 'file') throw new Error('--store must be sqljs or file');
const root = resolve(dirname(new URL(import.meta.url).pathname), '../../../..');

const require = createRequire(import.meta.url);
const SQL = await initSqlJs({
  locateFile: (f: string) => join(dirname(require.resolve('sql.js/dist/sql-wasm.wasm')), f),
});
const loadFile = loadPath ? resolve(process.env['INIT_CWD'] ?? process.cwd(), loadPath) : '';
const dir = store === 'file' ? mkdtempSync(join(tmpdir(), 'year-bench-')) : '';
const dbFile = join(dir, 'save.db');
if (store === 'file' && loadFile) copyFileSync(loadFile, dbFile);
const fileDb = store === 'file' ? nodeSqliteExecutor(dbFile) : undefined;
if (fileDb) await fileDb.query('PRAGMA journal_mode = WAL');
if (fileDb) await fileDb.query('PRAGMA synchronous = NORMAL');
/** The JSON round trip of the app's IPC (worker → UI thread → Rust and back). */
const viaJson = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const raw: ReturnType<typeof sqlJsExecutor> = fileDb
  ? {
      query: async (sql, params) => viaJson(await fileDb.query(sql, viaJson(params ?? []))),
      execBatch: async (st) => fileDb.execBatch(viaJson(st)),
    }
  : (() => {
      const mem = loadFile ? new SQL.Database(readFileSync(loadFile)) : new SQL.Database();
      return sqlJsExecutor(() => mem);
    })();

/** Time by statement (whitespace folded, numbers in the text kept: they are few). */
const bySql = new Map<string, { ms: number; n: number }>();
let sqlMs = 0;
let gameMs = 0;
let games = 0;
const note = (sql: string, ms: number) => {
  const k = sql.replace(/\s+/g, ' ').trim().slice(0, 160);
  const e = bySql.get(k) ?? { ms: 0, n: 0 };
  e.ms += ms;
  e.n++;
  bySql.set(k, e);
};
const timed: typeof raw = {
  ...raw,
  query: async (sql, params) => {
    const t = performance.now();
    const r = await raw.query(sql, params);
    const ms = performance.now() - t;
    sqlMs += ms;
    note(sql, ms);
    return r;
  },
  execBatch: async (st: readonly SqlStatement[]) => {
    const t = performance.now();
    await raw.execBatch(st);
    const ms = performance.now() - t;
    sqlMs += ms;
    // A batch is noted by its kinds of statement, each with an equal share of the time.
    const kinds = new Map<string, number>();
    for (const s of st) kinds.set(s.sql, (kinds.get(s.sql) ?? 0) + 1);
    for (const [s, n] of kinds) note(`[batch ×${n}] ${s}`, (ms * n) / Math.max(1, st.length));
  },
};
// As in the app's worker (T7-02): repeated reads between writes from the cache, only the rest timed.
const db = cachedReads(timed);
const c = content();
const pool = createMatchPool(join(root, 'content'), c, workers);
setMatchSimulator(async (setups: readonly MatchSetup[]) => {
  const t = performance.now();
  const rs = await pool.simulateMany(setups);
  gameMs += performance.now() - t;
  games += setups.length;
  return rs;
});
setAutopilot(true);
const job = async <T>(j: Parameters<typeof runJob>[0]) => {
  db.clear();
  return ((await runJob(j, db)) as unknown as { data: T }).data;
};

// A save from an older build is brought up first, as the app does when it opens one.
if (loadPath) await migrate(db);
if (!loadPath) {
  const t = performance.now();
  await runJob(
    {
      kind: 'newGame',
      masterSeed: seed,
      difficulty: 'NORMAL',
      now: '2027-03-01T10:00:00Z',
      start: 'O1',
    },
    db,
  );
  console.log(`new game ${((performance.now() - t) / 1000).toFixed(1)}s`);
}
await db.execBatch([
  { sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('passGameDays', '1')" },
]);
sqlMs = 0;
bySql.clear();

/** Time by the turn a stop ran (the turn code of the calendar after the stop). */
const byTurn = new Map<string, { ms: number; game: number; sql: number }>();
const year0 = (await job<StageData>({ kind: 'stage' })).calendar.year;
const t0 = performance.now();
let stops = 0;
let lastYear = year0;
let lap = t0;
/** The user's club now (`--team`). */
const teamLine = async (label: string) => {
  const d = await job<DashboardData>({ kind: 'dashboard' });
  const r = await job<RosterData>({ kind: 'roster' });
  const ovrs = r.players.map((p) => p.ovr).sort((a, b) => b - a);
  const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const [rec] = await db.query(
    `SELECT SUM(CASE WHEN (m.home_team_id = t.team_id AND m.home_score > m.away_score) OR (m.away_team_id = t.team_id AND m.away_score > m.home_score) THEN 1 ELSE 0 END) AS w,
            SUM(CASE WHEN (m.home_team_id = t.team_id AND m.home_score < m.away_score) OR (m.away_team_id = t.team_id AND m.away_score < m.home_score) THEN 1 ELSE 0 END) AS l
       FROM matches m JOIN teams t ON t.is_user = 1 AND (m.home_team_id = t.team_id OR m.away_team_id = t.team_id)
      WHERE m.status = 'FINAL' AND m.turn_code LIKE 'W%' AND m.season_id = (SELECT current_season_id FROM save_meta WHERE id = 1) - 1`,
  );
  const league = await loadLeagueRows(db);
  const clubs = await leagueClubs(db);
  const tsi = [];
  for (const k of clubs) tsi.push({ user: k.user, v: teamStrength(await loadTeam(db, k.abbr, c, { league }), (p) => ovr(p, c.ratings)) });
  const ai = tsi.filter((x) => !x.user).map((x) => x.v);
  const mine = tsi.find((x) => x.user)!.v;
  const rank = 1 + tsi.filter((x) => x.v > mine).length;
  console.log(
    `  [team ${label}] AI TSI mean ${mean(ai).toFixed(1)} (min ${Math.min(...ai).toFixed(1)}, max ${Math.max(...ai).toFixed(1)}) · user rank ${rank}/32 by TSI (${mine.toFixed(1)})`,
  );
  console.log(
    `  [team ${label}] last season ${Number(rec?.['w'] ?? 0)}-${Number(rec?.['l'] ?? 0)} · TSI ${d.user.tsi.toFixed(1)} · best 24 OVR ${mean(ovrs.slice(0, 24)).toFixed(1)} · roster OVR ${mean(ovrs).toFixed(1)} · age ${mean(r.players.map((p) => p.age)).toFixed(1)}`,
  );
};
if (team) await teamLine(String(year0));
for (;;) {
  const s = await job<StageData>({ kind: 'stage' });
  if (s.calendar.year !== lastYear) {
    console.log(`year ${lastYear}: ${((performance.now() - lap) / 1000).toFixed(1)}s`);
    if (team) await teamLine(String(s.calendar.year));
    lap = performance.now();
    lastYear = s.calendar.year;
  }
  if (s.calendar.year - year0 >= years) break;
  if (s.event) {
    const choice = s.event.choices[0]?.id;
    await job({ kind: 'chooseEvent', ...(choice ? { choice } : {}) });
    continue;
  }
  const [t, g, q] = [performance.now(), gameMs, sqlMs];
  const d = await job<DayData>({ kind: 'nextStop' });
  stops++;
  const code = d.calendar.turnCode;
  const e = byTurn.get(code) ?? { ms: 0, game: 0, sql: 0 };
  e.ms += performance.now() - t;
  e.game += gameMs - g;
  e.sql += sqlMs - q;
  byTurn.set(code, e);
}
const total = performance.now() - t0;
await pool.close();

const sec = (ms: number) => (ms / 1000).toFixed(1);
console.log(
  `\n${years} year(s) from ${loadPath || 'a new game'}, ${workers} workers: ${sec(total)}s, ${stops} stops, ${games} games.`,
);
console.log(
  `  games ${sec(gameMs)}s · SQL ${sec(sqlMs)}s · the rest ${sec(total - gameMs - sqlMs)}s`,
);
console.log('\nby turn (s): turn  total  games  SQL  rest');
for (const [k, v] of [...byTurn].sort((a, b) => b[1].ms - a[1].ms))
  console.log(
    `  ${k.padEnd(5)} ${sec(v.ms).padStart(6)} ${sec(v.game).padStart(6)} ${sec(v.sql).padStart(6)} ${sec(v.ms - v.game - v.sql).padStart(6)}`,
  );
const calls = [...bySql.values()].reduce((a, v) => a + v.n, 0);
console.log(
  `\n${calls} statements to the store (${db.stats.hits} more reads from the cache); the ${top} slowest (ms, count):`,
);
for (const [k, v] of [...bySql].sort((a, b) => b[1].ms - a[1].ms).slice(0, top))
  console.log(`  ${v.ms.toFixed(0).padStart(7)} ${String(v.n).padStart(7)}  ${k}`);
console.log(`\nthe ${top} most frequent (ms, count):`);
for (const [k, v] of [...bySql].sort((a, b) => b[1].n - a[1].n).slice(0, top))
  console.log(`  ${v.ms.toFixed(0).padStart(7)} ${String(v.n).padStart(7)}  ${k}`);
if (fileDb) {
  console.log(`\nsave file ${(statSync(dbFile).size / 1e6).toFixed(1)} MB`);
  fileDb.close();
  rmSync(dir, { recursive: true, force: true });
}
