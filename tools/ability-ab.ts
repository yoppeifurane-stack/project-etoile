/**
 * Ability value report (docs/05 §4, docs/04 §7.2; T2-10). For each ability, a standard roster whose
 * starter holds it plays a standard roster (neutral site, home and away in turn); the OFF run gives
 * the same player a shadow of it (same conditions, no effect), so both runs mark the same target
 * plays. Measures: success rate of the target plays for the ability side (the target of
 * Uncommon–Elite and red abilities, docs/04 §7.2), win rate (Legendaries), point margin.
 * T2-10b: receivers, coverage defenders and rushers are measured on their own plays (thrown to her,
 * she covered the target, her own pressure per pass; `roleOf` in lib/ability-ab.ts).
 * With --positions, also the effect of +10 on every attribute of each position's starter (§4.3).
 * Writes `<out>/ability-ab<-label>.md` and `.csv`.
 * Usage: pnpm ability-ab <id ...> | --all [--n 400] [--opponent POWER|FINESSE] [--seed 80000] [--positions] [--label x] [--out reports]
 */
import { join } from 'node:path';
import { loadContent, type Position } from '../packages/content/src/index.ts';
import { standardTeam } from '../packages/engine/src/index.ts';
import {
  holdersFor,
  pairedDiff,
  prepared,
  roleOf,
  runAb,
  RUSHER_TYPES,
  rusherTypedTeam,
  type RusherType,
  shadowOf,
  VALUE_TARGETS,
} from './lib/ability-ab.ts';
import { arg, intArg, positionals } from './lib/cli.ts';
import { readContentDir } from './lib/content-files.ts';
import { csvText, mdTable, writeReports } from './lib/report.ts';

const root = new URL('..', import.meta.url).pathname;
const c = loadContent(readContentDir(join(root, 'content')));
const n = intArg('n', 400);
const seed0 = BigInt(arg('seed', '80000'));
const out = arg('out', join(root, 'reports'));
const label = arg('label', '');
/** T2-10b: the opponent's rushers lean to power or finesse (for the pass-blocking abilities). */
const opponent = arg('opponent', '');
if (opponent && !(RUSHER_TYPES as readonly string[]).includes(opponent))
  throw new Error(`--opponent must be one of ${RUSHER_TYPES.join(', ')}`);
const makeB = (tid: string) =>
  opponent ? rusherTypedTeam(tid, opponent as RusherType) : standardTeam(tid);
const ids = process.argv.includes('--all') ? c.abilities.map((a) => a.id).sort() : positionals();
if (ids.length === 0) throw new Error('usage: pnpm ability-ab <id ...> | --all');
for (const id of ids)
  if (!c.abilities.some((a) => a.id === id)) throw new Error(`unknown ability ${id}`);

const base = standardTeam('X');
const fmt = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '-');
const rows: string[][] = [];
console.log(
  `${n} matches per run (seeds from ${seed0}), neutral site; the OFF run holds a shadow of the ability\n`,
);
console.log(
  `${'ability'.padEnd(20)}${'rarity'.padEnd(11)}${'fires/g'.padStart(8)}${'plays/g'.padStart(8)}${'Δsucc%'.padStart(8)}${'±se'.padStart(6)}${'Δwin%'.padStart(7)}${'±se'.padStart(6)}${'Δmargin'.padStart(9)}  target`,
);
for (const id of ids) {
  const a = c.abilities.find((x) => x.id === id)!;
  const holders = holdersFor(a, c.abilities, base);
  const suffix = (pid: string) => pid.slice(base.id.length + 1);
  const chem = a.combo ? ([holders[0]!.playerId, holders[1]!.playerId] as const) : undefined;
  const make = (tid: string) =>
    prepared(
      standardTeam(tid),
      holders.map((h) => ({ playerId: `${tid}-${suffix(h.playerId)}`, abilities: h.abilities })),
      undefined,
      chem ? [`${tid}-${suffix(chem[0])}`, `${tid}-${suffix(chem[1])}`] : undefined,
    );
  // T2-10b: measured on the holder's own plays where the record names her part.
  const role = roleOf(a);
  const own = {
    role,
    suffixes: holders.map((h) => suffix(h.playerId)),
    catchHook: (a.hooks as readonly string[]).includes('CATCH'),
  };
  const on = runAb(c, make, n, seed0, [a.id], c.abilities, own, makeB);
  const off = runAb(
    c,
    make,
    n,
    seed0,
    [a.id],
    c.abilities.map((x) => (x.id === a.id ? shadowOf(x) : x)),
    own,
    makeB,
  );
  const plays = (r: typeof on) => (role === 'team' ? r.target : r.own);
  const rate = (r: typeof on) => (plays(r).plays ? plays(r).success / plays(r).plays : NaN);
  const p1 = rate(on);
  const p0 = rate(off);
  // Injuries and fumbles are rare: the relative change of the rate (%), not points (T2-10b).
  const relative = role === 'injury' || role === 'fumble';
  const dsucc = relative ? 100 * (p1 / p0 - 1) : 100 * (p1 - p0);
  const se1 = Math.sqrt((p1 * (1 - p1)) / Math.max(1, plays(on).plays));
  const se0 = Math.sqrt((p0 * (1 - p0)) / Math.max(1, plays(off).plays));
  const sesucc = relative
    ? 100 * Math.sqrt((se1 / p0) ** 2 + ((p1 * se0) / (p0 * p0)) ** 2)
    : 100 * Math.sqrt(se1 * se1 + se0 * se0);
  const dwin = (100 * (on.wins - off.wins)) / n;
  const margin = pairedDiff(off.margins, on.margins);
  // Win-rate SE of the difference of two (nearly independent) runs.
  const sewin = 100 * Math.sqrt(0.5 / n);
  const t = a.combo || relative ? undefined : VALUE_TARGETS[a.rarity];
  const [value, se] = t?.measure === 'win' ? [dwin, sewin] : [dsucc, sesucc];
  const verdict =
    !t || !Number.isFinite(value)
      ? ''
      : value + 2 * se < t.range[0]
        ? 'low'
        : value - 2 * se > t.range[1]
          ? 'high'
          : 'ok';
  const tgt = t
    ? `${t.measure === 'win' ? 'win' : role} ${t.range[0]}–${t.range[1]}`
    : relative
      ? `${role} rate, relative %`
      : '-';
  console.log(
    `${id.padEnd(20)}${a.rarity.padEnd(11)}${fmt(on.triggers, 1).padStart(8)}${fmt(plays(on).plays / n, 1).padStart(8)}${fmt(dsucc, 1).padStart(8)}${fmt(sesucc, 1).padStart(6)}${fmt(dwin, 1).padStart(7)}${fmt(sewin, 1).padStart(6)}${fmt(margin.mean).padStart(9)}  ${tgt} ${verdict}`,
  );
  rows.push([
    id,
    a.rarity,
    fmt(on.triggers, 1),
    fmt(plays(on).plays / n, 1),
    fmt(dsucc, 1),
    fmt(sesucc, 1),
    fmt(dwin, 1),
    fmt(sewin, 1),
    fmt(margin.mean),
    fmt(margin.se),
    tgt,
    verdict,
  ]);
}

const positions: [Position, { mean: number; se: number }][] = [];
if (process.argv.includes('--positions')) {
  const plain = runAb(c, (tid) => standardTeam(tid), n, seed0);
  const starters: [Position, string][] = [
    ['QB', 'QB1'],
    ['RB', 'RB1'],
    ['WR', 'WR1'],
    ['TE', 'TE1'],
    ['OT', 'OT1'],
    ['OG', 'OG1'],
    ['C', 'C1'],
    ['DE', 'DE1'],
    ['DT', 'DT1'],
    ['OLB', 'OLB1'],
    ['ILB', 'ILB1'],
    ['CB', 'CB1'],
    ['S', 'S1'],
    ['K', 'K1'],
    ['P', 'P1'],
  ];
  for (const [pos, code] of starters) {
    const r = runAb(
      c,
      (tid) => prepared(standardTeam(tid), [], { playerId: `${tid}-${code}`, points: 10 }),
      n,
      seed0,
    );
    positions.push([pos, pairedDiff(plain.margins, r.margins)]);
  }
  positions.sort((x, y) => y[1].mean - x[1].mean);
  console.log('\nposition importance (+10 on every attribute of the starter, Δmargin):');
  for (const [p, d] of positions)
    console.log(`  ${p.padEnd(4)}${fmt(d.mean).padStart(8)} ± ${fmt(d.se)}`);
}

const head = [
  'ability',
  'rarity',
  'fires_per_game',
  'target_plays_per_game',
  'success_diff_pt',
  'success_se',
  'win_diff_pt',
  'win_se',
  'margin_diff',
  'margin_se',
  'target',
  'verdict',
];
const name = label ? `ability-ab-${label}` : 'ability-ab';
writeReports(out, {
  [`${name}.csv`]: csvText(head, rows),
  [`${name}.md`]: [
    `# Ability A/B (${n} matches per run, seeds from ${seed0})`,
    '',
    'A standard roster whose starter holds the ability against a standard roster, neutral site. OFF: the same player holds a shadow of it (same conditions, no effect). Target plays: plays where it (or its shadow) fired. Verdict low/high: more than 2 standard errors outside the target of docs/04 §7.2.',
    '',
    mdTable(head, rows),
    '',
    ...(positions.length
      ? [
          '## Position importance (docs/05 §4.3)',
          '',
          mdTable(
            ['position', 'Δmargin of +10', 'se'],
            positions.map(([p, d]) => [p, fmt(d.mean), fmt(d.se)]),
          ),
          '',
        ]
      : []),
  ].join('\n'),
});
