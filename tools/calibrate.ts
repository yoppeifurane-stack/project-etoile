/**
 * Minimal calibration report (T1-10c; completed in T1-23): plays N matches between standard
 * rosters and prints the KPIs of docs/03 §14.1 that can be measured now, next to their target
 * ranges, plus the pass diagnostics (separation at the catch, pressure, interception sources)
 * and the run diagnostics (T1-13). Play calling, kicks and penalties are still placeholders, so
 * several KPIs are for reference only.
 * @see docs/03_football_engine.md §14.1, docs/05_balance.md §2, docs/calibration/
 * Usage: pnpm calibrate [--n 2000] [--seed 70000]
 */
import { join } from 'node:path';
import { loadContent } from '../packages/content/src/index.ts';
import {
  addKickPlay,
  emptyKickDiagnostics,
  formatKickDiagnostics,
  addPassAnalysis,
  addRunAnalysis,
  emptyPassDiagnostics,
  emptyRunDiagnostics,
  formatPassDiagnostics,
  formatRunDiagnostics,
  simulateMatch,
  standardTeam,
} from '../packages/engine/src/index.ts';
import { readContentDir } from './lib/content-files.ts';

const root = new URL('..', import.meta.url).pathname;
const c = loadContent(readContentDir(join(root, 'content')));
const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
};
const n = Number(arg('n', '2000'));
const seed0 = BigInt(arg('seed', '70000'));
if (!Number.isInteger(n) || n <= 0) throw new Error('--n must be a positive integer');

const t = {
  points: 0,
  plays: 0,
  att: 0,
  comp: 0,
  passYds: 0,
  sacked: 0,
  ints: 0,
  rushes: 0,
  rushYds: 0,
  runs10: 0,
  third: 0,
  thirdConv: 0,
  fga: 0,
  fgm: 0,
  pat: 0,
  patGood: 0,
  punts: 0,
  turnovers: 0,
  penalties: 0,
  injuries: 0,
  rzTrips: 0,
  rzTd: 0,
  ot: 0,
  homeWins: 0,
  decided: 0,
};
const diag = emptyPassDiagnostics();
const runDiag = emptyRunDiagnostics();
const kickDiag = emptyKickDiagnostics();
/** Fouls by kind: [accepted, declined or offset]. */
const fouls = new Map<string, [number, number]>();
for (let i = 0; i < n; i++) {
  const r = simulateMatch({
    seed: seed0 + BigInt(i),
    rules: c.rules,
    balance: c.balance,
    commentary: c.commentary,
    content: c.pack,
    home: standardTeam('HOME'),
    away: standardTeam('AWAY'),
    options: { playoff: false },
  });
  t.points += r.finalScore.home + r.finalScore.away;
  t.injuries += r.injuries.length;
  for (const side of ['HOME', 'AWAY'] as const) {
    t.rzTrips += r.stats.teams[side].redZone.trips;
    t.rzTd += r.stats.teams[side].redZone.td;
  }
  if (r.overtime) t.ot++;
  if (r.winner !== 'TIE') {
    t.decided++;
    if (r.winner === 'HOME') t.homeWins++;
  }
  for (const b of [r.box.HOME, r.box.AWAY]) {
    t.plays += b.plays;
    t.att += b.passAttempts;
    t.comp += b.completions;
    t.passYds += b.passYards;
    t.sacked += b.sacked;
    t.ints += b.interceptionsThrown;
    t.rushes += b.rushes;
    t.rushYds += b.rushYards;
    t.fga += b.fieldGoalAttempts;
    t.fgm += b.fieldGoalsMade;
    t.punts += b.punts;
    t.turnovers += b.interceptionsThrown + b.fumblesLost;
    t.penalties += b.penalties;
  }
  for (const p of r.plays) {
    if ((p.result.type === 'RUN' || p.result.type === 'RUN_LOSS') && p.result.yards >= 10)
      t.runs10++;
    if (p.down === 3 && (p.kind === 'RUN' || p.kind === 'PASS')) {
      t.third++;
      if (p.result.firstDown || p.result.score === 'TOUCHDOWN') t.thirdConv++;
    }
    if (p.kind === 'PAT_KICK') {
      t.pat++;
      if (p.result.type === 'PAT_GOOD') t.patGood++;
    }
    if (p.result.pass) addPassAnalysis(diag, p.result.pass);
    if (p.result.run) addRunAnalysis(runDiag, p.result.run);
    addKickPlay(kickDiag, p);
    for (const f of p.result.penalties ?? []) {
      const c = fouls.get(f.kind) ?? [0, 0];
      c[f.accepted ? 0 : 1]++;
      fouls.set(f.kind, c);
    }
  }
}
const team = 2 * n;
const rows: [string, string, string][] = [
  ['points per team', (t.points / team).toFixed(1), '20–24'],
  ['scrimmage plays per team', (t.plays / team).toFixed(1), '60–67'],
  ['pass attempts', (t.att / team).toFixed(1), '32–36'],
  ['completion %', ((100 * t.comp) / t.att).toFixed(1), '62–67'],
  ['yards / attempt', (t.passYds / t.att).toFixed(2), '6.5–7.4'],
  ['sack % (per dropback)', ((100 * t.sacked) / (t.att + t.sacked)).toFixed(1), '5.5–8'],
  ['INT % (per attempt)', ((100 * t.ints) / t.att).toFixed(2), '1.8–2.8'],
  ['rushes', (t.rushes / team).toFixed(1), '25–29'],
  ['yards / carry', (t.rushYds / t.rushes).toFixed(2), '4.1–4.6'],
  ['runs of 10+ yd %', ((100 * t.runs10) / t.rushes).toFixed(1), '9–13'],
  ['3rd down conversion %', ((100 * t.thirdConv) / t.third).toFixed(1), '37–42'],
  ['red zone TD %', ((100 * t.rzTd) / t.rzTrips).toFixed(1), '52–62'],
  ['FG %', ((100 * t.fgm) / t.fga).toFixed(1), '82–88'],
  ['PAT %', ((100 * t.patGood) / t.pat).toFixed(1), '93–97'],
  ['punts', (t.punts / team).toFixed(2), '3.5–4.8'],
  ['turnovers', (t.turnovers / team).toFixed(2), '1.1–1.6'],
  ['accepted penalties', (t.penalties / team).toFixed(2), '4.5–6.5'],
  ['injuries (all severities)', (t.injuries / team).toFixed(2), '0.7–1.2'],
  ['home win %', ((100 * t.homeWins) / t.decided).toFixed(1), '53–57'],
  ['overtime %', ((100 * t.ot) / n).toFixed(1), '4–7'],
];
console.log(
  `${n} matches, standard rosters (seeds ${seed0}–${seed0 + BigInt(n - 1)}); play calling is a placeholder\n`,
);
console.log(`${'KPI'.padEnd(26)}${'measured'.padStart(10)}  target (docs/03 §14.1)`);
for (const [k, v, target] of rows) console.log(`${k.padEnd(26)}${v.padStart(10)}  ${target}`);
console.log('\npass diagnostics:');
for (const line of formatPassDiagnostics(diag)) console.log(`  ${line}`);
console.log('\nrun diagnostics (designed runs; scrambles are counted as rushes above):');
for (const line of formatRunDiagnostics(runDiag)) console.log(`  ${line}`);
console.log('\nkick diagnostics:');
for (const line of formatKickDiagnostics(kickDiag)) console.log(`  ${line}`);
console.log('\npenalties per team per game (accepted / declined or offset):');
for (const [kind, [a, d]] of [...fouls].sort((x, y) => y[1][0] - x[1][0]))
  console.log(
    `  ${kind.padEnd(30)}${(a / team).toFixed(2).padStart(6)} / ${(d / team).toFixed(2)}`,
  );
