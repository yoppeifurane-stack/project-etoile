/**
 * Provisional matchup matrix (T1-10): pass concepts × defensive calls, yards per play from a
 * fixed 1st & 10 on the own 25, standard rosters on both sides. Cells at least `--mark` yards above
 * the concept's row average are marked with `+`, below with `-`. EPA replaces yards in T1-25;
 * the full tool with the HTML heat map is T1-23.
 * @see docs/05_balance.md §5, docs/03_football_engine.md §6.11
 * Ends with the pass diagnostics of all cells together (separation at the catch, pressure,
 * interception sources: T1-10c). Then the same table for run plays (T1-13) with their diagnostics.
 * Usage: pnpm matchup [--n 1000] [--calls all] [--mark 0.5] [--seed 1]
 */
import { join } from 'node:path';
import { loadContent } from '../packages/content/src/index.ts';
import {
  emptyPassDiagnostics,
  formatPassDiagnostics,
  initialState,
  mergePassDiagnostics,
  mergeRunDiagnostics,
  emptyRunDiagnostics,
  formatRunDiagnostics,
  passMatchup,
  runMatchup,
  standardTeam,
  type GameState,
} from '../packages/engine/src/index.ts';
import { readContentDir } from './lib/content-files.ts';

const root = new URL('..', import.meta.url).pathname;
const { pack, balance, rules } = loadContent(readContentDir(join(root, 'content')));

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
};
const n = Number(arg('n', '1000'));
const mark = Number(arg('mark', '0.5'));
const seed = BigInt(arg('seed', '1'));
if (!Number.isInteger(n) || n <= 0) throw new Error('--n must be a positive integer');

/** One call per coverage by default (the nickel calls); `--calls all` uses every call. */
const DEFAULT_CALLS = [
  'NICKEL_C0_BLITZ',
  'NICKEL_C1_ROBBER',
  'NICKEL_C2',
  'NICKEL_C2M',
  'NICKEL_C3',
  'NICKEL_C4',
  'NICKEL_FZ3',
];
const calls = arg('calls', '') === 'all' ? pack.defCalls.map((c) => c.id) : DEFAULT_CALLS;
const plays = pack.offPlays.filter((p) => p.kind === 'PASS').map((p) => p.id);

const state: GameState = {
  ...initialState(rules, 'AWAY'),
  phase: 'SCRIMMAGE',
  possession: 'HOME',
  ballOn10: 250,
  down: 1,
  distance10: 100,
};
const home = standardTeam('HOME');
const away = standardTeam('AWAY');

const short = (id: string) =>
  id
    .replace(/^NICKEL_/, '')
    .replace(/_BLITZ$/, 'B')
    .replace(/_ROBBER$/, 'R');
const runPlays = pack.offPlays.filter((p) => p.kind === 'RUN').map((p) => p.id);
const width = Math.max(...[...plays, ...runPlays].map((p) => p.length)) + 2;
console.log(
  `yards per play, ${n} snaps each, 1st & 10 on the own 25 (+/- = ${mark} yd above/below the row average)\n`,
);
console.log(`${''.padEnd(width)}${calls.map((c) => short(c).padStart(9)).join('')}      avg`);
const all = emptyPassDiagnostics();
for (const playId of plays) {
  const ypp = calls.map((callId) => {
    const stats = passMatchup({
      content: pack,
      balance,
      offense: home,
      defense: away,
      playId,
      callId,
      n,
      seed,
      state,
    });
    mergePassDiagnostics(all, stats.diagnostics);
    return stats.yardsPerPlay;
  });
  const avg = ypp.reduce((a, b) => a + b, 0) / ypp.length;
  const cells = ypp.map((y) =>
    `${y.toFixed(1)}${y >= avg + mark ? '+' : y <= avg - mark ? '-' : ' '}`.padStart(9),
  );
  console.log(`${playId.padEnd(width)}${cells.join('')}${avg.toFixed(1).padStart(9)}`);
}

console.log('\nall cells together:');
for (const line of formatPassDiagnostics(all)) console.log(`  ${line}`);

console.log(`\nrun plays: yards per play, ${n} snaps each`);
console.log(`${''.padEnd(width)}${calls.map((c) => short(c).padStart(9)).join('')}      avg`);
const runs = emptyRunDiagnostics();
for (const playId of runPlays) {
  const ypp = calls.map((callId) => {
    const stats = runMatchup({
      content: pack,
      balance,
      offense: home,
      defense: away,
      playId,
      callId,
      n,
      seed,
      state,
    });
    mergeRunDiagnostics(runs, stats.diagnostics);
    return stats.yardsPerPlay;
  });
  const avg = ypp.reduce((a, b) => a + b, 0) / ypp.length;
  const cells = ypp.map((y) =>
    `${y.toFixed(1)}${y >= avg + mark ? '+' : y <= avg - mark ? '-' : ' '}`.padStart(9),
  );
  console.log(`${playId.padEnd(width)}${cells.join('')}${avg.toFixed(1).padStart(9)}`);
}
console.log('\nall run cells together:');
for (const line of formatRunDiagnostics(runs)) console.log(`  ${line}`);
