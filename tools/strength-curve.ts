/**
 * Strength curve (docs/05 §2.1, docs/03 §14.2): win % of the stronger team by the difference in
 * Team Strength Index, at a neutral site. The stronger team is the standard roster with every
 * attribute and coach rating raised by the difference (so the TSI difference is exact, docs/05 §3);
 * it plays HOME in half of the matches and AWAY in the other half. Ties count as half a win.
 * A difference passes (✓) when the 95% interval of the measured rate meets the target range.
 * Writes `<out>/strength-curve.md` and `strength-curve.html` (line chart with the targets).
 * Usage: pnpm strength-curve [--n 400] [--diffs 0,3,6,10,15] [--seed 90000] [--out reports]
 */
import { join } from 'node:path';
import { loadContent } from '../packages/content/src/index.ts';
import {
  shiftedTeam,
  simulateMatch,
  standardTeam,
  STRENGTH_TARGETS,
  teamStrength,
} from '../packages/engine/src/index.ts';
import { ovr } from '../packages/core/src/index.ts';
import { arg, intArg } from './lib/cli.ts';
import { readContentDir } from './lib/content-files.ts';
import { htmlPage, lineChartSvg, mdTable, writeReports } from './lib/report.ts';

const root = new URL('..', import.meta.url).pathname;
const c = loadContent(readContentDir(join(root, 'content')));
const n = intArg('n', 400);
/** The display OVR (T2-01) for the TSI. */
const byOvr = (p: Parameters<typeof ovr>[0]) => ovr(p, c.ratings);
const seed0 = BigInt(arg('seed', '90000'));
const out = arg('out', join(root, 'reports'));
const diffs = arg('diffs', STRENGTH_TARGETS.map((t) => t.diff).join(','))
  .split(',')
  .map(Number);
if (diffs.some((d) => !Number.isInteger(d) || d < 0 || d > 29))
  throw new Error('--diffs must be integers 0–29');

interface Row {
  diff: number;
  tsi: number;
  winPct: number;
  ci: number;
  target: { min: number; max: number } | undefined;
  ok: boolean | undefined;
}
const rows: Row[] = [];
console.log(`win % of the stronger team, ${n} matches per difference, neutral site\n`);
console.log(
  `${'diff'.padStart(5)}${'win %'.padStart(9)}${'±95%'.padStart(8)}  target (docs/03 §14.2)`,
);
for (const diff of diffs) {
  let wins = 0;
  let tsi = 0;
  for (let i = 0; i < n; i++) {
    const strongHome = i % 2 === 0;
    const home = strongHome ? shiftedTeam(standardTeam('HOME'), diff) : standardTeam('HOME');
    const away = strongHome ? standardTeam('AWAY') : shiftedTeam(standardTeam('AWAY'), diff);
    if (i === 0) {
      tsi = Math.abs(teamStrength(home, byOvr) - teamStrength(away, byOvr));
      if (Math.abs(tsi - diff) > 1e-9) throw new Error(`TSI difference ${tsi} is not ${diff}`);
    }
    const r = simulateMatch({
      seed: seed0 + BigInt(i),
      rules: c.rules,
      balance: c.balance,
      commentary: c.commentary,
      epTable: c.epTable,
      content: c.pack,
      home,
      away,
      options: { playoff: false, neutralSite: true },
    });
    const strong = strongHome ? 'HOME' : 'AWAY';
    wins += r.winner === 'TIE' ? 0.5 : r.winner === strong ? 1 : 0;
  }
  const p = wins / n;
  const ci = 196 * Math.sqrt((p * (1 - p)) / n);
  const target = STRENGTH_TARGETS.find((t) => t.diff === diff);
  const ok = target ? 100 * p + ci >= target.min && 100 * p - ci <= target.max : undefined;
  rows.push({ diff, tsi, winPct: 100 * p, ci, target, ok });
  const range = target
    ? `${target.min === target.max ? target.min : `${target.min}–${target.max}`} ${ok ? '✓' : '✗'}`
    : '-';
  console.log(
    `${`+${diff}`.padStart(5)}${(100 * p).toFixed(1).padStart(9)}${ci.toFixed(1).padStart(8)}  ${range}`,
  );
}

const targetText = (r: Row) =>
  r.target
    ? r.target.min === r.target.max
      ? `${r.target.min}`
      : `${r.target.min}–${r.target.max}`
    : '-';
const table = mdTable(
  ['TSI diff', 'win %', '±95%', 'target', ''],
  rows.map((r) => [
    `+${r.diff}`,
    r.winPct.toFixed(1),
    r.ci.toFixed(1),
    targetText(r),
    r.ok === undefined ? '' : r.ok ? '✓' : '✗',
  ]),
);
const intro = `${n} matches per difference (seeds from ${seed0}), neutral site, standard roster against the same roster raised by the difference.`;
writeReports(out, {
  'strength-curve.md': `# Strength curve\n\n${intro}\n\n${table}\n`,
  'strength-curve.html': htmlPage(
    'Strength curve: win % by TSI difference',
    `<p>${intro} Green bars: targets of docs/03 §14.2. Lines: 95% intervals.</p>\n${lineChartSvg({
      xs: rows.map((r) => r.diff),
      series: [{ name: 'win %', ys: rows.map((r) => r.winPct), err: rows.map((r) => r.ci) }],
      bands: rows
        .filter((r) => r.target)
        .map((r) => ({ x: r.diff, min: r.target!.min, max: r.target!.max })),
      xLabel: 'TSI difference',
      yLabel: 'win % of the stronger team',
    })}`,
  ),
});
