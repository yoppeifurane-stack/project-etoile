/**
 * M2 completion check (docs/09 Phase 2, T2-13). Plays N seasons of the generated league
 * (abilities and chemistry on) and reports:
 *  - the KPIs of docs/03 §14.1 on those games: the pass/fail of the KPIs (ADR-003), next to as
 *    many games between standard rosters (`pnpm calibrate`'s setting, the no-ability comparison); with --diagnose also a round robin of the same rosters as
 *    generated, without abilities, and without abilities or chemistry (where a gap comes from);
 *  - ② every play where a Legendary fired, and how many carry the gold commentary line;
 *  - ability holders in the league rosters (docs/04 §12.3, for reference);
 *  - ④ the starting abilities of generated players by OVR band against docs/04 §12.1.
 * Writes `<out>/m2-check.md`.
 * @see docs/09_roadmap.md (M2), docs/calibration/T2-13.md
 * T2-21 (ADR-004): 32 clubs, 285 games a season; the default is 6 seasons (about 1,700 games,
 * like T2-13's 30 seasons of 8 clubs), and --diagnose replays each season's regular-season
 * schedule (not every pair) with the four variants.
 * T2-17: the matches run on a pool of workers (`--workers N`; the results are the same).
 * Usage: pnpm m2-check [--seasons 6] [--seed 1] [--gen 4000] [--diagnose] [--workers N] [--out reports]
 */
import { join } from 'node:path';
import { loadContent } from '../packages/content/src/index.ts';
import { runSeasonAsync } from '../packages/core/src/index.ts';
import { createMatchPool, defaultWorkers } from './lib/match-pool.ts';
import {
  addMatchKpis,
  emptyKpiTotals,
  kpiRows,
  standardTeam,
  type KpiRow,
} from '../packages/engine/src/index.ts';
import { arg, intArg } from './lib/cli.ts';
import { readContentDir } from './lib/content-files.ts';
import {
  addLegendaries,
  emptyLegendaryCount,
  LEAGUE_VARIANTS,
  replaySetups,
  fullRarityPositions,
  RARITY_ORDER,
  sampleBand,
  withinTwoSe,
  type BandSample,
} from './lib/m2-check.ts';
import { mdTable, writeReports } from './lib/report.ts';

const root = new URL('..', import.meta.url).pathname;
const c = loadContent(readContentDir(join(root, 'content')));
const seasons = intArg('seasons', 6);
const seed0 = BigInt(arg('seed', '1'));
const genN = intArg('gen', 4000);
const out = arg('out', join(root, 'reports'));
const pool = createMatchPool(join(root, 'content'), c, intArg('workers', defaultWorkers()));
const byId = new Map(c.abilities.map((a) => [a.id, a]));
const legendary = new Set(c.abilities.filter((a) => a.rarity === 'LEGENDARY').map((a) => a.id));
const pct = (x: number, d = 1) => (Number.isFinite(x) ? (100 * x).toFixed(d) : '-');

// League seasons: KPIs, Legendaries, holders. Matches are added up as they finish (holding
// thousands of match records runs out of memory).
// --diagnose: each season's rosters also replay its regular-season schedule, with the chemistry the
// season ended with, as generated, without abilities, without abilities or chemistry.
const diagnose = process.argv.includes('--diagnose');
const league = emptyKpiTotals();
const variants = new Map(LEAGUE_VARIANTS.map((v) => [v, emptyKpiTotals()]));
const legend = emptyLegendaryCount();
const holders = { players: 0, LEGENDARY: 0, ELITE: 0, RARE: 0, NEGATIVE: 0 };
for (let k = 0; k < seasons; k++) {
  const seed = seed0 + BigInt(k);
  const s = await runSeasonAsync({ content: c, seed, year: k, simulateMany: pool.simulateMany });
  for (const g of s.games) {
    addMatchKpis(league, g.match);
    addLegendaries(legend, g.match, legendary);
  }
  for (const r of s.rosters.values())
    for (const p of r.players) {
      holders.players++;
      const rar = new Set(p.abilities.map((id) => byId.get(id)!.rarity));
      for (const k2 of ['LEGENDARY', 'ELITE', 'RARE', 'NEGATIVE'] as const)
        if (rar.has(k2)) holders[k2]++;
    }
  if (diagnose)
    for (const v of LEAGUE_VARIANTS)
      for (const m of await pool.simulateMany(
        replaySetups(c, s.rosters, s.weeks.flat(), seed, v, s.chemistry),
      ))
        addMatchKpis(variants.get(v)!, m);
  process.stderr.write(`\rseason ${k + 1}/${seasons}`);
}
process.stderr.write('\n');

// The same number of matches between standard rosters (pnpm calibrate's setting).
const standard = emptyKpiTotals();
for (let i0 = 0; i0 < league.matches; i0 += 64) {
  const batch = Array.from({ length: Math.min(64, league.matches - i0) }, (_, k) => ({
    seed: 70000n + BigInt(i0 + k),
    rules: c.rules,
    balance: c.balance,
    commentary: c.commentary,
    epTable: c.epTable,
    content: c.pack,
    home: standardTeam('HOME'),
    away: standardTeam('AWAY'),
    options: { playoff: false },
  }));
  for (const m of await pool.simulateMany(batch)) addMatchKpis(standard, m);
}
await pool.close();

const columns: [string, KpiRow[]][] = [
  ['league season (verdict)', kpiRows(league)],
  ...(diagnose
    ? LEAGUE_VARIANTS.map((v) => [`replay: ${v}`, kpiRows(variants.get(v)!)] as [string, KpiRow[]])
    : []),
  ['standard (no abilities)', kpiRows(standard)],
];
const fmtK = (r: KpiRow) => `${r.value.toFixed(r.digits)}${r.inRange ? '' : ' ✗'}`;
const kpiTable = mdTable(
  ['KPI', 'target', ...columns.map(([name]) => name)],
  columns[0]![1].map((r, i) => [
    r.label,
    `${r.min}–${r.max}`,
    ...columns.map(([, rows]) => fmtK(rows[i]!)),
  ]),
);

const legendIds = [...legendary].sort();
const legendTable = mdTable(
  ['Legendary', 'plays fired', 'with the gold line'],
  legendIds.map((id) => [id, String(legend.fired[id] ?? 0), String(legend.gold[id] ?? 0)]),
);

const holderTable = mdTable(
  ['holders', 'league rosters', 'docs/04 §12.3 (steady state)'],
  [
    ['Legendary', `${pct(holders.LEGENDARY / holders.players)}%`, '2–4%'],
    ['Elite', `${pct(holders.ELITE / holders.players)}%`, '10–15%'],
    ['Rare', `${pct(holders.RARE / holders.players)}%`, '35–45%'],
    ['red', `${pct(holders.NEGATIVE / holders.players)}%`, '25–35%'],
  ],
);

// ④ Generated players by band.
const full = fullRarityPositions(c.abilities);
const bandRows = (b: BandSample, positive: number) => [
  String(b.ovr),
  `${b.meanCount.toFixed(2)} / ${b.targetMean}`,
  ...RARITY_ORDER.map(
    (r) =>
      `${pct(b.shares[r])} / ${pct(b.target[r])}${withinTwoSe(b.shares[r], b.target[r], positive) ? '' : ' ✗'}`,
  ),
  `${pct(b.red)} / ${pct(b.targetRed)}${withinTwoSe(b.red, b.targetRed, b.players) ? '' : ' ✗'}`,
];
const head = ['OVR', 'abilities / target', 'U %', 'R %', 'E %', 'L %', 'red %'];
const allRows: string[][] = [];
const fullRows: string[][] = [];
for (const ovr of [50, 60, 70, 80]) {
  const a = sampleBand(c, ovr, genN, seed0);
  allRows.push(bandRows(a, Math.round(a.meanCount * a.players)));
  // Since T2-16 no position holds every rarity (QB and OLB lost their Elite): no second table.
  if (full.length) {
    const f = sampleBand(c, ovr, genN, seed0, full);
    fullRows.push(bandRows(f, Math.round(f.meanCount * f.players)));
  }
}

const md = [
  `# M2 check (${seasons} seasons from seed ${seed0}, ${league.matches} league games)`,
  '',
  '## KPIs (docs/03 §14.1)',
  '',
  `The KPI verdict is the league season (ADR-003); the standard rosters are the comparison without abilities. League season: the generated rosters of \`pnpm season\` (abilities, chemistry, injuries). ${diagnose ? `Replay: the same rosters play each season's regular-season schedule again (${variants.get('asIs')!.matches} games each): seasonEnd = abilities and the chemistry the season ended with, asIs = as generated (starting chemistry), noAbilities = abilities removed, bare = abilities and chemistry removed. ` : ''}Standard: ${standard.matches} games between standard rosters (seeds from 70000). ✗: outside the target.`,
  '',
  kpiTable,
  '',
  '## ② Legendaries in the commentary',
  '',
  legendTable,
  '',
  '## Ability holders in the league rosters',
  '',
  holderTable,
  '',
  `## ④ Starting abilities by OVR band (docs/04 §12.1, ${genN} players per band)`,
  '',
  'Each cell: measured / table. ✗: more than 2 standard errors from the table.',
  '',
  '### All positions (a rarity a position lacks steps down: E and L shares fall)',
  '',
  mdTable(head, allRows),
  '',
  ...(full.length
    ? [`### Positions with every rarity (${full.join(', ')})`, '', mdTable(head, fullRows), '']
    : ['No position holds a positive ability of every rarity (since T2-16).', '']),
].join('\n');
console.log(md);
writeReports(out, { 'm2-check.md': md });
