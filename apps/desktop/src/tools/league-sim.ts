/**
 * `pnpm league-sim` (T4-14, docs/05 §11): plays N whole years of a new game the way the app does
 * (the same worker code over sql.js: contracts, FA, the draft, development, money, staff), with
 * the AI GM running every club, the user's too, and writes the league health report.
 * The games of a week run on a pool of threads (`--workers N`; the results are the same).
 * Run with vite-node (the worker's content is bundled by Vite):
 *   pnpm league-sim [--seasons 30] [--seed 20270301] [--workers N] [--out reports] [--save league.db] [--load league.db]
 * `--load` goes on from a saved league (e.g. year 10, to measure the match KPIs on long-run rosters
 * quickly, T4-18); every season it plays then counts as "year 2+".
 * @see docs/05_balance.md §11, §12
 */
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import initSqlJs from 'sql.js';
import { addMatchKpis, emptyKpiTotals, kpiRows, type MatchResult, type MatchSetup } from '@etoile/engine';
import { cachedReads, turnState } from '@etoile/persistence';
import { createMatchPool, defaultWorkers } from '../../../../tools/lib/match-pool.ts';
import { arg, intArg } from '../../../../tools/lib/cli.ts';
import { mdTable, writeReports } from '../../../../tools/lib/report.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import { sqlJsExecutor } from '../save-slots/browser-store.ts';
import { content } from '../worker/content.ts';
import { setAutopilot } from '../worker/contracts.ts';
import { runJob } from '../worker/jobs.ts';
import { setMatchSimulator } from '../worker/match.ts';
import { correlation, offTarget, seasonHealth, type SeasonHealth } from './leagueHealth.ts';

const seasons = intArg('seasons', 30);
const seed = arg('seed', '20270301');
const workers = intArg('workers', defaultWorkers());
const out0 = arg('out', '');
const savePath = arg('save', '');
const loadPath = arg('load', '');
const root = resolve(dirname(new URL(import.meta.url).pathname), '../../../..');
const out = out0 ? resolve(process.env['INIT_CWD'] ?? process.cwd(), out0) : join(root, 'reports');

const require = createRequire(import.meta.url);
const SQL = await initSqlJs({ locateFile: (f: string) => join(dirname(require.resolve('sql.js/dist/sql-wasm.wasm')), f) });
const file = loadPath ? new SQL.Database(readFileSync(resolve(process.env['INIT_CWD'] ?? process.cwd(), loadPath))) : new SQL.Database();
const raw = sqlJsExecutor(() => file);
const check = (sql: string, params: readonly unknown[] = []) => {
  if (params.some((x) => x === undefined)) throw new Error(`undefined parameter in: ${sql.replace(/\s+/g, ' ').slice(0, 200)}`);
};
// The reads cached between writes, as in the app's worker (T7-02; the results are the same).
const db = cachedReads({
  ...raw,
  query: (sql, params) => (check(sql, params), raw.query(sql, params)),
  execBatch: (st) => (st.forEach((x) => check(x.sql, x.params)), raw.execBatch(st)),
});
const c = content();
const pool = createMatchPool(join(root, 'content'), c, workers);
let kpi = emptyKpiTotals();
/** The match KPIs of every season but a new league's first (ADR-007: the KPIs are judged on these). */
const kpiLater = emptyKpiTotals();
let firstSeason = !loadPath;
setMatchSimulator(async (setups: readonly MatchSetup[]) => {
  const rs: MatchResult[] = await pool.simulateMany(setups);
  for (const r of rs) {
    addMatchKpis(kpi, r);
    if (!firstSeason) addMatchKpis(kpiLater, r);
  }
  return rs;
});
setAutopilot(true);

if (!loadPath) await runJob({ kind: 'newGame', masterSeed: seed, difficulty: 'VETERAN', now: '2027-03-01T10:00:00Z' }, db);
const startSeason = (await turnState(db)).seasonId;
const t0 = performance.now();
const reports: { h: SeasonHealth; kpiOff: string[]; secs: number }[] = [];
let kpiFirst: ReturnType<typeof kpiRows> = [];
let lap = performance.now();
while (reports.length < seasons) {
  const before = await turnState(db);
  await runJob({ kind: 'advanceTurn', auto: true }, db);
  // A season's report once the next season's O1 is over (retirements, promotions).
  if (before.turnCode !== 'O1' || before.seasonId === startSeason) continue;
  firstSeason = false;
  const h = await seasonHealth(db, before.seasonId - 1);
  const kpiOff = kpiRows(kpi).filter((k) => !k.inRange).map((k) => `${k.id} ${k.value.toFixed(k.digits)}`);
  // The first season's KPIs, for the year-1 check (T7-01: completion, plays, home wins).
  if (reports.length === 0) kpiFirst = kpiRows(kpi);
  const secs = (performance.now() - lap) / 1000;
  lap = performance.now();
  reports.push({ h, kpiOff, secs });
  kpi = emptyKpiTotals();
  const v = (id: string) => h.lines.find((l) => l.id === id)!.value;
  console.log(
    `${h.year} ${secs.toFixed(0)}s champion ${h.champion}  starters ${v('startersOvr').toFixed(1)}  L ${v('legendaryCount').toFixed(0)} E/R/red ${v('elitePct').toFixed(1)}/${v('rarePct').toFixed(1)}/${v('redPct').toFixed(1)}%  net ${v('netMin').toFixed(0)}…${v('netMax').toFixed(0)}  TSI sd ${v('tsiSpread').toFixed(2)} wins ${v('winsMin')}–${v('winsMax')}`,
  );
}
await pool.close();

// The report: a row a season, then the last ten seasons' means against the targets.
const ids = reports[0]!.h.lines.map((l) => l.id);
const fmt = (n: number) => (Math.abs(n) >= 100 ? n.toFixed(0) : n.toFixed(Math.abs(n) >= 10 ? 1 : 2));
const flag = (h: SeasonHealth, id: string) => {
  const l = h.lines.find((x) => x.id === id)!;
  return offTarget(l) ? `**${fmt(l.value)}⚠**` : fmt(l.value);
};
const last = reports.slice(-Math.min(10, reports.length));
const meanOf = (id: string) => last.reduce((s, r) => s + r.h.lines.find((l) => l.id === id)!.value, 0) / last.length;
const titles = new Map<string, number>();
for (const r of reports) titles.set(r.h.champion, (titles.get(r.h.champion) ?? 0) + 1);
const playoffClubs = new Set(reports.map((r) => r.h.champion)).size;
// Do strong clubs stay strong (D-21)? Each season's wins against the season before's, the AI clubs.
const persistence = reports.slice(1).map((r, i) => {
  const prev = reports[i]!.h.wins;
  const clubs = [...r.h.wins.keys()].filter((t) => prev.has(t)).sort();
  return correlation(clubs.map((t) => prev.get(t)!), clubs.map((t) => r.h.wins.get(t)!));
});
const persistenceMean = persistence.length ? persistence.reduce((a, b) => a + b, 0) / persistence.length : 0;
const summary = ids.map((id) => {
  const t = reports[0]!.h.lines.find((l) => l.id === id)!.target;
  const m = meanOf(id);
  const off = t !== undefined && (m < t[0] || m > t[1]);
  return [id, off ? `**${fmt(m)}⚠**` : fmt(m), t ? `${t[0]}〜${t[1]}` : ''];
});
const text = [
  `# League health (pnpm league-sim)`,
  '',
  `${seasons} seasons, seed ${seed}, ${workers} workers, ${((performance.now() - t0) / 1000).toFixed(0)}s. Every club by the AI GM (autopilot).`,
  '',
  `## The last ${last.length} seasons (mean)`,
  '',
  mdTable(['line', 'value', 'target'], summary),
  '',
  `## Match KPIs from the second year on (${loadPath ? 'every season played' : 'year 1 left out'}; ADR-007)`,
  '',
  mdTable(
    ['KPI', 'value', 'target'],
    kpiRows(kpiLater).map((k) => [k.id, k.inRange ? k.value.toFixed(k.digits) : `**${k.value.toFixed(k.digits)}⚠**`, `${k.min}〜${k.max}`]),
  ),
  '',
  `## Match KPIs of the first season (${loadPath ? 'the first season played' : 'year 1, the generated league'})`,
  '',
  mdTable(
    ['KPI', 'value', 'target'],
    kpiFirst.map((k) => [k.id, k.inRange ? k.value.toFixed(k.digits) : `**${k.value.toFixed(k.digits)}⚠**`, `${k.min}〜${k.max}`]),
  ),
  '',
  `Wins from one season to the next (the AI clubs, D-21): correlation ${persistenceMean.toFixed(2)} (${persistence.map((x) => x.toFixed(2)).join(', ') || '—'}).`,
  '',
  `Champions: ${playoffClubs} clubs in ${reports.length} seasons; most titles ${Math.max(...titles.values())} (${[...titles].filter(([, n]) => n === Math.max(...titles.values())).map(([t]) => t).join(', ')}).`,
  '',
  `## Season by season`,
  '',
  mdTable(
    ['year', 'champion', ...ids, 'KPI out of range', 's'],
    reports.map((r) => [String(r.h.year), r.h.champion, ...ids.map((id) => flag(r.h, id)), r.kpiOff.join('; ') || '—', r.secs.toFixed(0)]),
  ),
  '',
].join('\n');
writeReports(out, { 'league-sim.md': text });
if (savePath) writeFileSync(resolve(process.env['INIT_CWD'] ?? process.cwd(), savePath), file.export());
