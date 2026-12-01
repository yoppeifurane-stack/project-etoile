/**
 * Plays one match in the terminal, one line per play, then the team totals.
 * Every play is resolved for real and called by the coach AI (T1-17 to T1-19). Both teams are the standard roster.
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
  epTable: content.epTable,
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
// Leaders and team numbers from the statistics (docs/03 §13.4).
const st = r.stats;
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
console.log(
  `${'3rd down'.padEnd(15)}${`${st.teams.HOME.thirdDown.conv}/${st.teams.HOME.thirdDown.att}`.padEnd(18)}${st.teams.AWAY.thirdDown.conv}/${st.teams.AWAY.thirdDown.att}`,
);
console.log(
  `${'red zone TD'.padEnd(15)}${`${st.teams.HOME.redZone.td}/${st.teams.HOME.redZone.trips}`.padEnd(18)}${st.teams.AWAY.redZone.td}/${st.teams.AWAY.redZone.trips}`,
);
console.log(
  `${'possession'.padEnd(15)}${fmt(st.teams.HOME.possessionSeconds).padEnd(18)}${fmt(st.teams.AWAY.possessionSeconds)}`,
);
const leader = (
  label: string,
  key: (x: (typeof st.players)[string]) => number,
  show: (id: string, x: (typeof st.players)[string]) => string,
) => {
  const best = Object.entries(st.players).sort((a, b) => key(b[1]) - key(a[1]))[0];
  if (best && key(best[1]) > 0) console.log(`${label.padEnd(15)}${show(best[0], best[1])}`);
};
console.log('');
leader(
  'passing',
  (x) => x.passing.yards,
  (id, x) =>
    `${id} ${x.passing.comp}/${x.passing.att}, ${x.passing.yards} yd, ${x.passing.td} TD, ${x.passing.int} INT, rating ${x.passing.rating.toFixed(1)}`,
);
leader(
  'rushing',
  (x) => x.rushing.yards,
  (id, x) =>
    `${id} ${x.rushing.att} for ${x.rushing.yards} yd, ${x.rushing.td} TD (long ${x.rushing.long})`,
);
leader(
  'receiving',
  (x) => x.receiving.yards,
  (id, x) =>
    `${id} ${x.receiving.rec} rec (${x.receiving.targets} tgt), ${x.receiving.yards} yd, YAC ${x.receiving.yac}`,
);
leader(
  'tackles',
  (x) => x.defense.tackles,
  (id, x) => `${id} ${x.defense.tackles} (sacks ${x.defense.sacks}, TFL ${x.defense.tfl})`,
);
if (r.injuries.length)
  console.log(
    `injuries       ${r.injuries.map((i) => `${i.playerId} (${i.weeks} wk)`).join(', ')}`,
  );
console.log(`\nchecksum ${r.checksum}`);
