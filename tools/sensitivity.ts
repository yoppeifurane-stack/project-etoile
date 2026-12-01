/**
 * Sensitivity of the KPIs to coefficients (docs/05 §2.1, §12; docs/03 §14.4): for each key of
 * balance.json, plays the same N seeds with the value at −pct%, as is, and +pct% (common random
 * numbers, docs/05 §2.2) and prints the KPIs of docs/03 §14.1. "per range" is the change from
 * −pct% to +pct% divided by the width of the KPI's target range: how far the change moves a KPI
 * relative to its target. The keys are ranked by their largest such effect, leaving out home win %
 * and overtime % (one outcome per match against a narrow range: mostly noise at these sample sizes). Writes
 * `<out>/sensitivity.md`.
 * Usage: pnpm sensitivity <key> [<key> ...] [--n 400] [--pct 10] [--seed 70000] [--out reports]
 *   e.g. pnpm sensitivity fg.center run.ybcBase injury.severity.0.share
 */
import { join } from 'node:path';
import { loadContent, type BalanceConfig } from '../packages/content/src/index.ts';
import {
  addMatchKpis,
  emptyKpiTotals,
  kpiRows,
  simulateMatch,
  standardTeam,
  type KpiRow,
} from '../packages/engine/src/index.ts';
import { balanceNumber, scaledBalance } from './lib/balance-path.ts';
import { arg, intArg, positionals } from './lib/cli.ts';
import { readContentDir } from './lib/content-files.ts';
import { mdTable, writeReports } from './lib/report.ts';

const root = new URL('..', import.meta.url).pathname;
const c = loadContent(readContentDir(join(root, 'content')));
const n = intArg('n', 400);
const pct = Number(arg('pct', '10'));
const seed0 = BigInt(arg('seed', '70000'));
const out = arg('out', join(root, 'reports'));
const keys = positionals();
if (keys.length === 0) throw new Error('usage: pnpm sensitivity <key> [<key> ...]');
if (!(pct > 0 && pct < 100)) throw new Error('--pct must be between 0 and 100');
try {
  for (const k of keys) balanceNumber(c.balance, k);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}

function kpis(balance: BalanceConfig): KpiRow[] {
  const t = emptyKpiTotals();
  for (let i = 0; i < n; i++)
    addMatchKpis(
      t,
      simulateMatch({
        seed: seed0 + BigInt(i),
        rules: c.rules,
        balance,
        commentary: c.commentary,
        epTable: c.epTable,
        content: c.pack,
        home: standardTeam('HOME'),
        away: standardTeam('AWAY'),
        options: { playoff: false },
      }),
    );
  return kpiRows(t);
}

/** Match-level KPIs left out of the ranking (see the header). */
const NOISY: ReadonlySet<string> = new Set(['homeWinPct', 'overtimePct']);
const fmt = (x: number, d: number) => (Number.isFinite(x) ? x.toFixed(d) : '-');
const base = kpis(c.balance);
const sections: string[] = [];
const ranking: [string, number, string][] = [];
console.log(`${n} matches per setting (seeds from ${seed0}), ±${pct}%\n`);
for (const key of keys) {
  const value = balanceNumber(c.balance, key);
  const lo = kpis(scaledBalance(c.balance, key, 1 - pct / 100));
  const hi = kpis(scaledBalance(c.balance, key, 1 + pct / 100));
  const rows = base.map((b, i) => {
    const change = hi[i]!.value - lo[i]!.value;
    const perRange = change / (b.max - b.min);
    return { b, lo: lo[i]!, hi: hi[i]!, change, perRange };
  });
  const top = rows
    .filter((r) => Number.isFinite(r.perRange) && !NOISY.has(r.b.id))
    .sort((x, y) => Math.abs(y.perRange) - Math.abs(x.perRange))[0];
  ranking.push([key, top ? Math.abs(top.perRange) : 0, top?.b.label ?? '-']);
  console.log(
    `${key} = ${value} (−${pct}%: ${fmt(value * (1 - pct / 100), 4)}, +${pct}%: ${fmt(value * (1 + pct / 100), 4)})`,
  );
  console.log(
    `${'KPI'.padEnd(26)}${`−${pct}%`.padStart(9)}${'base'.padStart(9)}${`+${pct}%`.padStart(9)}${'change'.padStart(9)}${'per range'.padStart(11)}`,
  );
  for (const r of rows)
    console.log(
      `${r.b.label.padEnd(26)}${fmt(r.lo.value, r.b.digits).padStart(9)}${fmt(r.b.value, r.b.digits).padStart(9)}${fmt(r.hi.value, r.b.digits).padStart(9)}${fmt(r.change, r.b.digits).padStart(9)}${fmt(r.perRange, 2).padStart(11)}`,
    );
  console.log('');
  sections.push(
    `## ${key} = ${value}\n\n${mdTable(
      ['KPI', `−${pct}%`, 'base', `+${pct}%`, 'change', 'per range', 'target'],
      rows.map((r) => [
        r.b.label,
        fmt(r.lo.value, r.b.digits),
        fmt(r.b.value, r.b.digits),
        fmt(r.hi.value, r.b.digits),
        fmt(r.change, r.b.digits),
        fmt(r.perRange, 2),
        `${r.b.min}–${r.b.max}`,
      ]),
    )}\n`,
  );
}
ranking.sort((x, y) => y[1] - x[1]);
console.log('largest effect (change from −% to +% / target range width):');
for (const [k, v, label] of ranking)
  console.log(`  ${k.padEnd(36)}${v.toFixed(2).padStart(6)}  ${label}`);
writeReports(out, {
  'sensitivity.md': [
    `# Sensitivity: ±${pct}%, ${n} matches per setting`,
    '',
    `Same seeds for every setting (common random numbers, docs/05 §2.2). "per range" = change from −${pct}% to +${pct}% / width of the target range (docs/03 §14.1).`,
    '',
    mdTable(
      ['key', 'largest effect', 'KPI'],
      ranking.map(([k, v, l]) => [k, v.toFixed(2), l]),
    ),
    '',
    ...sections,
  ].join('\n'),
});
