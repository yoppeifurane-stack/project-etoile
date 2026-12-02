/**
 * Performance check (T2-17, docs/03 G7, docs/07 §10, ADR-004): one match between standard
 * rosters, one week of the league (16 matches) one by one and on the worker pool, and a whole
 * season (272 + 13 matches) on the pool, against the targets: 80 ms a match, 1.5 s a week, 30 s
 * a season. The times depend on the machine; `--workers` sets the pool (default: the cores, ≤ 8).
 * Usage: pnpm bench [--workers N] [--matches 30] [--seed 1]
 */
import { join } from 'node:path';
import { loadContent } from '../packages/content/src/index.ts';
import { runSeasonAsync, seasonSteps } from '../packages/core/src/index.ts';
import { simulateMatch, standardTeam } from '../packages/engine/src/index.ts';
import { arg, intArg } from './lib/cli.ts';
import { readContentDir } from './lib/content-files.ts';
import { createMatchPool, defaultWorkers } from './lib/match-pool.ts';

const root = new URL('..', import.meta.url).pathname;
const dir = join(root, 'content');
const c = loadContent(readContentDir(dir));
const workers = intArg('workers', defaultWorkers());
const n = intArg('matches', 30);
const seed = BigInt(arg('seed', '1'));
const TARGET = { match: 80, week: 1500, season: 30000 } as const;
const ms = (t0: number) => performance.now() - t0;
const verdict = (x: number, t: number) => (x < t ? '✓' : '✗');

// Warm up, then one match between standard rosters.
const setup = (i: number) => ({
  seed: 90000n + BigInt(i),
  rules: c.rules,
  balance: c.balance,
  commentary: c.commentary,
  content: c.pack,
  epTable: c.epTable,
  abilityDefs: c.abilities,
  home: standardTeam('HOME'),
  away: standardTeam('AWAY'),
  options: { playoff: false },
});
for (let i = 0; i < 20; i++) simulateMatch(setup(-1 - i));
let t0 = performance.now();
for (let i = 0; i < n; i++) simulateMatch(setup(i));
const match = ms(t0) / n;

// The first week of a league season (generated rosters with abilities and chemistry).
const week1 = seasonSteps({ content: c, seed }).next().value as Parameters<
  typeof simulateMatch
>[0][];
t0 = performance.now();
for (const s of week1) simulateMatch(s);
const weekSync = ms(t0);
const pool = createMatchPool(dir, c, workers);
// Warm the workers up (the first matches of a fresh thread run slower).
for (let k = 0; k < 2; k++) await pool.simulateMany(week1);
t0 = performance.now();
await pool.simulateMany(week1);
const weekPool = ms(t0);

t0 = performance.now();
await runSeasonAsync({ content: c, seed, simulateMany: pool.simulateMany });
const season = ms(t0);
await pool.close();

console.log(`machine: ${workers} workers\n`);
console.log(
  `one match (standard rosters, ${n} matches)  ${match.toFixed(1).padStart(8)} ms   target < ${TARGET.match} ms  ${verdict(match, TARGET.match)}`,
);
console.log(
  `one week, one by one (${week1.length} matches)       ${weekSync.toFixed(0).padStart(8)} ms   (${(weekSync / week1.length).toFixed(0)} ms a league match)`,
);
console.log(
  `one week on the pool                     ${weekPool.toFixed(0).padStart(8)} ms   target < ${TARGET.week} ms  ${verdict(weekPool, TARGET.week)}`,
);
console.log(
  `one season on the pool (285 matches)     ${(season / 1000).toFixed(1).padStart(8)} s    target < ${TARGET.season / 1000} s    ${verdict(season, TARGET.season)}`,
);
