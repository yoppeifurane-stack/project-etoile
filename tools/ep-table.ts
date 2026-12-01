/**
 * Generates content/ep_table.json (docs/03 §11.6, T1-25): plays N matches between standard
 * rosters and measures, for every down × ball position × distance, the value of the next score
 * in the half for the team with the ball; also kickoffs, tries, 3rd/4th down conversion and punt
 * ends. The coaches of these matches decide with the current table (or the approximation with
 * `--approx`, or when there is no table yet), so run it again after a big change until the
 * table settles.
 * Usage: pnpm ep-table [--n 10000] [--seed 50000] [--prior 30] [--approx] [--out content/ep_table.json]
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BalanceSchema, loadContent } from '../packages/content/src/index.ts';
import {
  addMatchEp,
  buildEpTable,
  emptyEpCounts,
  ENGINE_VERSION,
  simulateMatch,
  standardTeam,
} from '../packages/engine/src/index.ts';
import { arg, intArg } from './lib/cli.ts';
import { readContentDir } from './lib/content-files.ts';

const root = new URL('..', import.meta.url).pathname;
const files = readContentDir(join(root, 'content'));
const n = intArg('n', 10000);
const prior = Number(arg('prior', '30'));
const seed0 = BigInt(arg('seed', '50000'));
const out = arg('out', join(root, 'content', 'ep_table.json'));
const approx = process.argv.includes('--approx') || !files.some((f) => f.path === 'ep_table.json');

// Without a table yet, content needs one to load: start from the approximation.
const bootstrap = (): string => {
  const balance = BalanceSchema.parse(
    JSON.parse(files.find((f) => f.path === 'balance.json')!.text),
  );
  const empty = buildEpTable(emptyEpCounts(), balance, {
    engineVersion: ENGINE_VERSION,
    seed: '0',
    prior: 1,
  });
  return JSON.stringify(empty);
};
const c = loadContent(
  files.some((f) => f.path === 'ep_table.json')
    ? files
    : [...files, { path: 'ep_table.json', text: bootstrap() }],
);

const counts = emptyEpCounts();
for (let i = 0; i < n; i++)
  addMatchEp(
    counts,
    simulateMatch({
      seed: seed0 + BigInt(i),
      rules: c.rules,
      balance: c.balance,
      commentary: c.commentary,
      content: c.pack,
      home: standardTeam('HOME'),
      away: standardTeam('AWAY'),
      options: { playoff: false },
      ...(approx ? {} : { epTable: c.epTable }),
    }),
  );
const table = buildEpTable(counts, c.balance, {
  engineVersion: ENGINE_VERSION,
  seed: String(seed0),
  prior,
});
writeFileSync(out, JSON.stringify(table) + '\n');
const ep = (down: number, ballOn: number, col: number) =>
  table.ep[down - 1]![Math.floor(ballOn / table.ballOnStep)]![col]!;
const ten = table.distanceBuckets.indexOf(10);
console.log(
  `${n} matches (seeds from ${seed0}), coaches using the ${approx ? 'approximation' : 'current table'}`,
);
console.log(
  `1st & 10: own 25 ${ep(1, 25, ten).toFixed(2)} | midfield ${ep(1, 50, ten).toFixed(2)} | opp 25 ${ep(1, 75, ten).toFixed(2)} | opp 10 ${ep(1, 90, ten).toFixed(2)}`,
);
console.log(
  `kickoff ${table.kickoff} | try ${table.pat} | 4th/3rd & 1 converts ${(100 * table.conversion[0]!).toFixed(1)}%`,
);
console.log(`wrote ${out}`);
