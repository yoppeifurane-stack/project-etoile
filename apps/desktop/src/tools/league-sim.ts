/**
 * `pnpm league-sim` (T4-14, docs/05 §11): plays N whole years of a new game the way the app does
 * (the same worker code over sql.js: contracts, FA, the draft, development, money, staff), with
 * the AI GM running every club, the user's too, and writes the league health report.
 * The games of a week run on a pool of threads (`--workers N`; the results are the same).
 * Run with vite-node (the worker's content is bundled by Vite):
 *   pnpm league-sim [--seasons 30] [--seed 20270301] [--workers N] [--out reports] [--save league.db]
 * @see docs/05_balance.md §11, §12
 */
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import initSqlJs from 'sql.js';
import { addMatchKpis, emptyKpiTotals, kpiRows, type MatchResult, type MatchSetup } from '@etoile/engine';
import { turnState } from '@etoile/persistence';
import { createMatchPool, defaultWorkers } from '../../../../tools/lib/match-pool.ts';
import { arg, intArg } from '../../../../tools/lib/cli.ts';
import { mdTable, writeReports } from '../../../../tools/lib/report.ts';
import { writeFileSync } from 'node:fs';
import { sqlJsExecutor } from '../save-slots/browser-store.ts';
import { content } from '../worker/content.ts';
import { setAutopilot } from '../worker/contracts.ts';
import { runJob } from '../worker/jobs.ts';
import { setMatchSimulator } from '../worker/match.ts';
import { offTarget, seasonHealth, type SeasonHealth } from './leagueHealth.ts';

const seasons = intArg('seasons', 30);
const seed = arg('seed', '20270301');
const workers = intArg('workers', defaultWorkers());
const out0 = arg('out', '');
const savePath = arg('save', '');
const root = resolve(dirname(new URL(import.meta.url).pathname), '../../../..');
const out = out0 ? resolve(process.env['INIT_CWD'] ?? process.cwd(), out0) : join(root, 'reports');

const require = createRequire(import.meta.url);
const SQL = await initSqlJs({ locateFile: (f: string) => join(dirname(require.resolve('sql.js/dist/sql-wasm.wasm')), f) });
const file = new SQL.Database();
const raw = sqlJsExecutor(() => file);
const check = (sql: string, params: readonly unknown[] = []) => {
  if (params.some((x) => x === undefined)) throw new Error(`undefined parameter in: ${sql.replace(/\s+/g, ' ').slice(0, 200)}`);
};
const db: typeof raw = {
  ...raw,
  query: (sql, params) => (check(sql, params), raw.query(sql, params)),
  execBatch: (st) => (st.forEach((x) => check(x.sql, x.params)), raw.execBatch(st)),
};
const c = content();
const pool = createMatchPool(join(root, 'content'), c, workers);
let kpi = emptyKpiTotals();
setMatchSimulator(async (setups: readonly MatchSetup[]) => {
  const rs: MatchResult[] = await pool.simulateMany(setups);
  for (const r of rs) addMatchKpis(kpi, r);
  return rs;
});
setAutopilot(true);

await runJob({ kind: 'newGame', masterSeed: seed, difficulty: 'VETERAN', now: '2027-03-01T10:00:00Z' }, db);
const t0 = performance.now();
const reports: { h: SeasonHealth; kpiOff: string[]; secs: number }[] = [];
let lap = performance.now();
while (reports.length < seasons) {
  const before = await turnState(db);
  await runJob({ kind: 'advanceTurn', auto: true }, db);
  // A season's report once the next season's O1 is over (retirements, promotions).
  if (before.turnCode !== 'O1' || before.seasonId === 1) continue;
  const h = await seasonHealth(db, before.seasonId - 1);
  const kpiOff = kpiRows(kpi).filter((k) => !k.inRange).map((k) => `${k.id} ${k.value.toFixed(k.digits)}`);
  const secs = (performance.now() - lap) / 1000;
  lap = performance.now();
  reports.push({ h, kpiOff, secs });
  kpi = emptyKpiTotals();
  const v = (id: string) => h.lines.find((l) => l.id === id)!.value;
  console.log(
    `${h.year} ${secs.toFixed(0)}s champion ${h.champion}  starters ${v('startersOvr').toFixed(1)}  L/E/R ${v('legendaryPct').toFixed(1)}/${v('elitePct').toFixed(1)}/${v('rarePct').toFixed(1)}%  net ${v('netMin').toFixed(0)}…${v('netMax').toFixed(0)}`,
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
