/**
 * Calibration report (T1-10c minimal, finished in T1-23): plays N matches between standard
 * rosters (coach AI on both sides) and prints the KPIs of docs/03 §14.1 next to their target
 * ranges (✓ in range, ✗ out), then the pass, run, kick and penalty diagnostics. Since T2-13 the
 * KPI verdict is the generated league (`pnpm m2-check`, ADR-003); this is the comparison without
 * abilities and chemistry, and the place for the engine diagnostics. Writes the KPI
 * table to `<out>/calibration-n<N>-s<seed>.md` and `.csv`.
 * @see docs/03_football_engine.md §14.1, docs/05_balance.md §2, docs/calibration/
 * Usage: pnpm calibrate [--n 2000] [--seed 70000] [--out reports]
 */
import { join } from 'node:path';
import { loadContent } from '../packages/content/src/index.ts';
import {
  addKickPlay,
  addMatchKpis,
  emptyKickDiagnostics,
  emptyKpiTotals,
  formatKickDiagnostics,
  addPassAnalysis,
  addRunAnalysis,
  emptyPassDiagnostics,
  emptyRunDiagnostics,
  formatPassDiagnostics,
  formatRunDiagnostics,
  kpiRows,
  simulateMatch,
  standardTeam,
} from '../packages/engine/src/index.ts';
import { arg, intArg } from './lib/cli.ts';
import { readContentDir } from './lib/content-files.ts';
import { csvText, mdTable, writeReports } from './lib/report.ts';

const root = new URL('..', import.meta.url).pathname;
const c = loadContent(readContentDir(join(root, 'content')));
const n = intArg('n', 2000);
const seed0 = BigInt(arg('seed', '70000'));
const out = arg('out', join(root, 'reports'));

const totals = emptyKpiTotals();
const diag = emptyPassDiagnostics();
const runDiag = emptyRunDiagnostics();
const kickDiag = emptyKickDiagnostics();
/** Fouls by kind: [accepted, declined or offset]. */
const fouls = new Map<string, [number, number]>();
/** 4th downs: went for it, converted, punted, field goals (T1-25). */
const fourth = { go: 0, conv: 0, punt: 0, fg: 0 };
for (let i = 0; i < n; i++) {
  const r = simulateMatch({
    seed: seed0 + BigInt(i),
    rules: c.rules,
    balance: c.balance,
    commentary: c.commentary,
    epTable: c.epTable,
    content: c.pack,
    home: standardTeam('HOME'),
    away: standardTeam('AWAY'),
    options: { playoff: false },
  });
  addMatchKpis(totals, r);
  for (const p of r.plays) {
    if (p.result.pass) addPassAnalysis(diag, p.result.pass);
    if (p.result.run) addRunAnalysis(runDiag, p.result.run);
    addKickPlay(kickDiag, p);
    if (p.down === 4 && !p.result.type.startsWith('PENALTY')) {
      if (p.kind === 'RUN' || p.kind === 'PASS') {
        fourth.go++;
        if (p.result.firstDown || p.result.score === 'TOUCHDOWN') fourth.conv++;
      } else if (p.kind === 'PUNT') fourth.punt++;
      else if (p.kind === 'FIELD_GOAL') fourth.fg++;
    }
    for (const f of p.result.penalties ?? []) {
      const k = fouls.get(f.kind) ?? [0, 0];
      k[f.accepted ? 0 : 1]++;
      fouls.set(f.kind, k);
    }
  }
}
const team = 2 * n;
const kpis = kpiRows(totals);
const fmt = (x: number, d: number) => (Number.isFinite(x) ? x.toFixed(d) : '-');
const range = (k: { min: number; max: number }) => `${k.min}–${k.max}`;
const inRange = kpis.filter((k) => k.inRange).length;
console.log(`${n} matches, standard rosters (seeds ${seed0}–${seed0 + BigInt(n - 1)})\n`);
console.log(`${'KPI'.padEnd(26)}${'measured'.padStart(10)}  target (docs/03 §14.1)`);
for (const k of kpis)
  console.log(
    `${k.label.padEnd(26)}${fmt(k.value, k.digits).padStart(10)}  ${range(k).padEnd(9)} ${k.inRange ? '✓' : '✗'}`,
  );
console.log(`in range: ${inRange} / ${kpis.length}`);
console.log('\npass diagnostics:');
for (const line of formatPassDiagnostics(diag)) console.log(`  ${line}`);
console.log('\nrun diagnostics (designed runs; scrambles are counted as rushes above):');
for (const line of formatRunDiagnostics(runDiag)) console.log(`  ${line}`);
console.log('\nkick diagnostics:');
for (const line of formatKickDiagnostics(kickDiag)) console.log(`  ${line}`);
const all4 = fourth.go + fourth.punt + fourth.fg;
console.log(
  `\n4th downs: ${all4} | go ${((100 * fourth.go) / all4).toFixed(1)}% (converted ${((100 * fourth.conv) / Math.max(1, fourth.go)).toFixed(1)}%) | punt ${((100 * fourth.punt) / all4).toFixed(1)}% | field goal ${((100 * fourth.fg) / all4).toFixed(1)}%`,
);
console.log('\npenalties per team per game (accepted / declined or offset):');
for (const [kind, [a, d]] of [...fouls].sort((x, y) => y[1][0] - x[1][0]))
  console.log(
    `  ${kind.padEnd(30)}${(a / team).toFixed(2).padStart(6)} / ${(d / team).toFixed(2)}`,
  );

const name = `calibration-n${n}-s${seed0}`;
const table = kpis.map((k) => [
  k.id,
  k.label,
  fmt(k.value, k.digits),
  String(k.min),
  String(k.max),
  k.inRange ? 'yes' : 'no',
]);
writeReports(out, {
  [`${name}.csv`]: csvText(['id', 'label', 'value', 'min', 'max', 'in_range'], table),
  [`${name}.md`]: [
    `# Calibration: ${n} matches, seeds ${seed0}–${seed0 + BigInt(n - 1)}`,
    '',
    `Standard rosters, coach AI on both sides. ${inRange} of ${kpis.length} KPIs in range (docs/03 §14.1).`,
    '',
    mdTable(
      ['KPI', 'measured', 'target', ''],
      kpis.map((k) => [k.label, fmt(k.value, k.digits), range(k), k.inRange ? '✓' : '✗']),
    ),
    '',
    '## Pass diagnostics',
    '',
    ...formatPassDiagnostics(diag).map((l) => `- ${l}`),
    '',
    '## Run diagnostics',
    '',
    ...formatRunDiagnostics(runDiag).map((l) => `- ${l}`),
    '',
    '## Kick diagnostics',
    '',
    ...formatKickDiagnostics(kickDiag).map((l) => `- ${l}`),
    '',
  ].join('\n'),
});
