/**
 * "OVR 80, no ability" against "OVR 75 with one Elite" (docs/05 §4.2, M2 ③; T2-12). For each Elite
 * ability and each scheme of its side (offense: AIR_RAID / BALANCED / GROUND; defense:
 * MAN_PRESSURE / BALANCED / ZONE), both versions of the starter play on a standard roster against a
 * standard roster on the same seeds. Prints the margin and win % of the Elite version minus the
 * OVR 80 version, and whether the better version changes with the scheme.
 * Writes `<out>/ovr-vs-ability<-label>.md` and `.csv`.
 * Usage: pnpm ovr-vs-ability [<id ...>] [--n 1000] [--seed 80000] [--label x] [--out reports]
 *   (default: every positive Elite ability)
 */
import { join } from 'node:path';
import { loadContent } from '../packages/content/src/index.ts';
import { arg, intArg, positionals } from './lib/cli.ts';
import { readContentDir } from './lib/content-files.ts';
import {
  compareOvrAbility,
  flipVerdict,
  SCHEMES,
  sideOf,
  type Comparison,
} from './lib/ovr-vs-ability.ts';
import { csvText, mdTable, writeReports } from './lib/report.ts';

const root = new URL('..', import.meta.url).pathname;
const c = loadContent(readContentDir(join(root, 'content')));
const n = intArg('n', 1000);
const seed0 = BigInt(arg('seed', '80000'));
const out = arg('out', join(root, 'reports'));
const label = arg('label', '');
const given = positionals();
const ids =
  given.length > 0
    ? given
    : c.abilities
        .filter((a) => a.category === 'POSITIVE' && a.rarity === 'ELITE')
        .map((a) => a.id)
        .sort();

const fmt = (x: number, d = 2) => x.toFixed(d);
const rows: string[][] = [];
const verdicts: string[][] = [];
console.log(
  `${n} matches per version and scheme (seeds from ${seed0}); Elite version (+5 and the ability) − OVR 80 version (+10)\n`,
);
console.log(
  `${'ability'.padEnd(20)}${'scheme'.padEnd(14)}${'Δmargin'.padStart(9)}${'±se'.padStart(7)}${'Δwin%'.padStart(8)}${'fires/g'.padStart(9)}`,
);
for (const id of ids) {
  const a = c.abilities.find((x) => x.id === id);
  if (!a) throw new Error(`unknown ability ${id}`);
  const side = sideOf(a);
  const res: Comparison[] = [];
  for (const scheme of Object.keys(SCHEMES[side])) {
    const r = compareOvrAbility(c, id, scheme, n, seed0);
    res.push(r);
    console.log(
      `${id.padEnd(20)}${scheme.padEnd(14)}${fmt(r.margin.mean).padStart(9)}${fmt(r.margin.se).padStart(7)}${fmt(r.win, 1).padStart(8)}${fmt(r.elite75.triggers, 1).padStart(9)}`,
    );
    rows.push([
      id,
      a.rarity,
      side,
      scheme,
      fmt(r.margin.mean),
      fmt(r.margin.se),
      fmt(r.win, 1),
      fmt(r.elite75.triggers, 1),
    ]);
  }
  const v = flipVerdict(res);
  console.log(`${id.padEnd(20)}verdict: ${v}\n`);
  verdicts.push([id, side, v]);
}
const flips = verdicts.filter((v) => v[2]!.endsWith('flip')).length;
console.log(`${flips} of ${verdicts.length} abilities change the better version with the scheme`);

const head = [
  'ability',
  'rarity',
  'side',
  'scheme',
  'd_margin',
  'se',
  'd_win_pct',
  'fires_per_game',
];
const md = [
  '# OVR 80（能力なし）と OVR 75＋Elite（`05` §4.2）',
  '',
  `${n} matches per version and scheme, seeds from ${seed0}. Δ = Elite version − OVR 80 version (paired by seed).`,
  '',
  mdTable(head, rows),
  '',
  mdTable(['ability', 'side', 'verdict'], verdicts),
  '',
  'verdict: "clear flip" = ahead and behind in different schemes, both beyond 2 se; "flip" = the signs differ; "elite" / "ovr" = the same version in every scheme.',
  '',
].join('\n');
const name = `ovr-vs-ability${label ? `-${label}` : ''}`;
writeReports(out, { [`${name}.md`]: md, [`${name}.csv`]: csvText(head, rows) });
