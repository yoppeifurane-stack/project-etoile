/**
 * Matchup matrix (docs/05 §5, docs/03 §6.11): pass and run plays × defensive calls, standard
 * rosters, `--n` snaps per cell from one situation. The measure is EPA per play (T1-25: the worth
 * of the state after the play minus before, with content/ep_table.json); `--metric yards` shows
 * yards per play instead. Cells at least `--mark` above the play's average across calls get `+`,
 * below `-`. Checks of docs/05 §5: cells further than ±0.35 EPA from the play's average
 * (magnitude) and dominant plays and calls. Writes `<out>/matchup.html` (heat map).
 * Situations: 1st-10 (own 25, default), 3rd-long (3rd & 8 at midfield), red-zone (1st & 10 at the
 * opponent's 15), goal-line (1st & goal at the 3).
 * Usage: pnpm matchup [--n 1000] [--calls all] [--metric epa|yards] [--situation 1st-10]
 *                     [--mark 0.08] [--seed 1] [--out reports]
 */
import { join } from 'node:path';
import { loadContent } from '../packages/content/src/index.ts';
import {
  emptyPassDiagnostics,
  emptyRunDiagnostics,
  formatPassDiagnostics,
  formatRunDiagnostics,
  initialState,
  mergePassDiagnostics,
  mergeRunDiagnostics,
  passMatchup,
  runMatchup,
  standardTeam,
  type GameState,
} from '../packages/engine/src/index.ts';
import { arg, intArg } from './lib/cli.ts';
import { readContentDir } from './lib/content-files.ts';
import { escapeHtml, heatColor, htmlPage, writeReports } from './lib/report.ts';

const root = new URL('..', import.meta.url).pathname;
const { pack, balance, rules, epTable } = loadContent(readContentDir(join(root, 'content')));
const n = intArg('n', 1000);
const metric = arg('metric', 'epa');
if (metric !== 'epa' && metric !== 'yards') throw new Error('--metric must be epa or yards');
const mark = Number(arg('mark', metric === 'epa' ? '0.08' : '0.5'));
const seed = BigInt(arg('seed', '1'));
const out = arg('out', join(root, 'reports'));
/** docs/05 §5: no cell further than this from the play's average (EPA per play). */
const MAX_SPREAD = 0.35;

const SITUATIONS: Record<
  string,
  { label: string; ballOn: number; down: 1 | 2 | 3 | 4; toGo: number }
> = {
  '1st-10': { label: '1st & 10 on the own 25', ballOn: 25, down: 1, toGo: 10 },
  '3rd-long': { label: '3rd & 8 at midfield', ballOn: 50, down: 3, toGo: 8 },
  'red-zone': { label: "1st & 10 at the opponent's 15", ballOn: 85, down: 1, toGo: 10 },
  'goal-line': { label: '1st & goal at the 3', ballOn: 97, down: 1, toGo: 3 },
};
const sit = SITUATIONS[arg('situation', '1st-10')];
if (!sit) throw new Error(`--situation must be one of ${Object.keys(SITUATIONS).join(', ')}`);
const state: GameState = {
  ...initialState(rules, 'AWAY'),
  phase: 'SCRIMMAGE',
  possession: 'HOME',
  ballOn10: sit.ballOn * 10,
  down: sit.down,
  distance10: sit.toGo * 10,
};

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
const offense = standardTeam('HOME');
const defense = standardTeam('AWAY');
const common = { content: pack, balance, rules, epTable, offense, defense, n, seed, state };
const short = (id: string) =>
  id
    .replace(/^NICKEL_/, '')
    .replace(/_BLITZ$/, 'B')
    .replace(/_ROBBER$/, 'R');
const value = (s: { epaPerPlay?: number; yardsPerPlay: number }) =>
  metric === 'epa' ? s.epaPerPlay! : s.yardsPerPlay;
const digits = metric === 'epa' ? 2 : 1;

interface Row {
  play: string;
  v: number[];
}
const goalLine = sit.ballOn >= 95;
const passPlays = pack.offPlays
  .filter((p) => p.kind === 'PASS' && (goalLine || p.formation !== 'GOAL_LINE'))
  .map((p) => p.id);
const runPlays = pack.offPlays
  .filter((p) => p.kind === 'RUN' && (goalLine || p.formation !== 'GOAL_LINE'))
  .map((p) => p.id);
const width = Math.max(...[...passPlays, ...runPlays].map((p) => p.length)) + 2;

function table(title: string, rows: Row[]): void {
  console.log(`\n${title}`);
  console.log(`${''.padEnd(width)}${calls.map((c) => short(c).padStart(9)).join('')}      avg`);
  for (const r of rows) {
    const avg = r.v.reduce((a, b) => a + b, 0) / r.v.length;
    const cells = r.v.map((y) =>
      `${y.toFixed(digits)}${y >= avg + mark ? '+' : y <= avg - mark ? '-' : ' '}`.padStart(9),
    );
    console.log(`${r.play.padEnd(width)}${cells.join('')}${avg.toFixed(digits).padStart(9)}`);
  }
}

/** Dominant plays and calls (docs/05 §5); cells beyond ±MAX_SPREAD from the row average. */
function checks(rows: readonly Row[]) {
  const colAvg = calls.map((_, j) => rows.reduce((t, r) => t + r.v[j]!, 0) / rows.length);
  const rowAvg = rows.map((r) => r.v.reduce((a, b) => a + b, 0) / r.v.length);
  return {
    offense: rows.filter((r) => r.v.every((y, j) => y >= colAvg[j]!)).map((r) => r.play),
    defense: calls.filter((_, j) => rows.every((r, i) => r.v[j]! <= rowAvg[i]!)),
    extreme: rows.flatMap((r, i) =>
      r.v.flatMap((y, j) =>
        Math.abs(y - rowAvg[i]!) > MAX_SPREAD
          ? [`${r.play} × ${short(calls[j]!)} ${(y - rowAvg[i]!).toFixed(2)}`]
          : [],
      ),
    ),
  };
}

function report(kind: string, rows: Row[]): void {
  const c = checks(rows);
  console.log(`dominant ${kind}: ${c.offense.join(', ') || 'none'}`);
  console.log(`dominant defensive call vs ${kind}s: ${c.defense.join(', ') || 'none'}`);
  if (metric === 'epa')
    console.log(
      `cells beyond ±${MAX_SPREAD} EPA of the play's average: ${c.extreme.length ? c.extreme.join(' | ') : 'none'}`,
    );
}

console.log(
  `${metric === 'epa' ? 'EPA' : 'yards'} per play, ${n} snaps each, ${sit.label} (+/- = ${mark} above/below the play's average)`,
);
const passDiag = emptyPassDiagnostics();
const passRows: Row[] = passPlays.map((playId) => ({
  play: playId,
  v: calls.map((callId) => {
    const s = passMatchup({ ...common, playId, callId });
    mergePassDiagnostics(passDiag, s.diagnostics);
    return value(s);
  }),
}));
table('pass plays', passRows);
report('pass concept', passRows);
console.log('\nall pass cells together:');
for (const line of formatPassDiagnostics(passDiag)) console.log(`  ${line}`);

const runDiag = emptyRunDiagnostics();
const runRows: Row[] = runPlays.map((playId) => ({
  play: playId,
  v: calls.map((callId) => {
    const s = runMatchup({ ...common, playId, callId });
    mergeRunDiagnostics(runDiag, s.diagnostics);
    return value(s);
  }),
}));
table('run plays', runRows);
report('run play', runRows);
console.log('\nall run cells together:');
for (const line of formatRunDiagnostics(runDiag)) console.log(`  ${line}`);

const scale = metric === 'epa' ? MAX_SPREAD : 2;
const heat = (title: string, rows: Row[]) => {
  const head = `<tr><th></th>${calls.map((c) => `<th>${escapeHtml(short(c))}</th>`).join('')}<th>avg</th></tr>`;
  const body = rows
    .map((r) => {
      const avg = r.v.reduce((a, b) => a + b, 0) / r.v.length;
      const cells = r.v
        .map(
          (y) =>
            `<td style="background:${heatColor(y - avg, scale)}" title="${(y - avg).toFixed(2)} vs the play's average">${y.toFixed(digits)}</td>`,
        )
        .join('');
      return `<tr><td>${escapeHtml(r.play)}</td>${cells}<td>${avg.toFixed(digits)}</td></tr>`;
    })
    .join('\n');
  return `<h2>${escapeHtml(title)}</h2><table>${head}\n${body}</table>`;
};
writeReports(out, {
  'matchup.html': htmlPage(
    `Matchup: ${metric === 'epa' ? 'EPA' : 'yards'} per play by defensive call`,
    `<p>${n} snaps per cell, ${escapeHtml(sit.label)}, standard rosters, seed ${seed}. Orange: better for the offense than the play's average; blue: worse (full colour at ±${scale}).</p>\n${heat('Pass plays', passRows)}\n${heat('Run plays', runRows)}`,
  ),
});
