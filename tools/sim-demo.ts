/**
 * Plays one match in the terminal, one line per play, then the team totals.
 * Passes (T1-10), runs (T1-13) and kicks (T1-14) are resolved for real; play calling and penalties are still placeholders
 * (packages/engine/src/match/placeholder.ts). Both teams are the standard roster.
 * @see docs/03_football_engine.md §1.1, §13.3
 * Usage: pnpm sim:demo [seed] [--playoff]   (seed: decimal 64-bit, default 1)
 */
import { join } from 'node:path';
import { loadContent } from '../packages/content/src/index.ts';
import { readContentDir } from './lib/content-files.ts';
import {
  createMatch,
  parseSeed,
  standardTeam,
  type PlayRecord,
  type TeamBox,
} from '../packages/engine/src/index.ts';

const root = new URL('..', import.meta.url).pathname;
const content = loadContent(readContentDir(join(root, 'content')));

const args = process.argv.slice(2);
const seedArg = args.find((a) => !a.startsWith('--')) ?? '1';
const playoff = args.includes('--playoff');

const sim = createMatch({
  seed: parseSeed(seedArg),
  rules: content.rules,
  balance: content.balance,
  commentary: content.commentary,
  content: content.pack,
  home: standardTeam('HOME'),
  away: standardTeam('AWAY'),
  options: { playoff },
});

const other = (side: string) => (side === 'HOME' ? 'AWAY' : 'HOME');
const period = (p: number) => (p <= 4 ? `Q${p}` : p === 5 ? 'OT ' : `OT${p - 4}`);
const clock = (s: number) =>
  `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
const ORDINAL = ['', '1st', '2nd', '3rd', '4th'];

function situation(p: PlayRecord): string {
  if (p.kind === 'KICKOFF' || p.kind === 'ONSIDE_KICK') return 'KICKOFF';
  if (p.kind === 'FREE_KICK') return 'FREE KICK';
  if (p.kind === 'PAT_KICK' || p.kind === 'TWO_POINT') return 'TRY';
  const goal = p.distance >= 100 - p.ballOn;
  return `${ORDINAL[p.down]} & ${goal ? 'G' : p.distance}`;
}

/** Field position in the usual notation: own half "HOME 35", opponent half "AWAY 30". */
const spot = (p: PlayRecord) =>
  p.ballOn <= 50 ? `${p.offense} ${p.ballOn}` : `${other(p.offense)} ${100 - p.ballOn}`;

console.log(`seed ${seedArg}${playoff ? ' (playoff)' : ''}\n`);
for (let p = sim.step(); p; p = sim.step()) {
  const line = `${period(p.period)} ${clock(p.clock)}  ${situation(p).padEnd(9)} ${spot(p).padEnd(8)} | ${p.text}`;
  console.log(`${line}  | HOME ${p.score.HOME} - ${p.score.AWAY} AWAY${p.isKeyPlay ? '  *' : ''}`);
}

const r = sim.result();
console.log(
  `\nFINAL  HOME ${r.finalScore.home} - ${r.finalScore.away} AWAY  (${r.winner === 'TIE' ? 'tie' : `${r.winner} wins`}${r.overtime ? ', overtime' : ''})\n`,
);

const rows: [string, (b: TeamBox) => string][] = [
  ['plays', (b) => String(b.plays)],
  ['first downs', (b) => String(b.firstDowns)],
  ['passing', (b) => `${b.completions}/${b.passAttempts}, ${b.passYards} yd`],
  ['sacked', (b) => String(b.sacked)],
  ['QB hits', (b) => String(b.qbHitsTaken)],
  ['interceptions', (b) => String(b.interceptionsThrown)],
  ['rushing', (b) => `${b.rushes} for ${b.rushYards} yd`],
  ['fumbles lost', (b) => String(b.fumblesLost)],
  ['punts', (b) => String(b.punts)],
  ['field goals', (b) => `${b.fieldGoalsMade}/${b.fieldGoalAttempts}`],
  ['penalties', (b) => String(b.penalties)],
];
console.log(`${''.padEnd(15)}${'HOME'.padEnd(18)}AWAY`);
for (const [label, f] of rows)
  console.log(`${label.padEnd(15)}${f(r.box.HOME).padEnd(18)}${f(r.box.AWAY)}`);
console.log(`\nchecksum ${r.checksum}`);
