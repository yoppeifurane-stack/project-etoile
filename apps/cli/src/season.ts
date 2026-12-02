/**
 * Headless season (T1-26): plays a season of the league from content/ and prints the week-by-week
 * scores, the standings by division, the playoffs, the champion and the season leaders.
 * With --seasons N it plays N seasons (seeds seed … seed + N − 1) and prints a summary.
 * @see docs/02_gdd.md §5, docs/09_roadmap.md T1-26
 * T2-17: the matches of a week run on a pool of workers (`--workers N`, default the cores ≤ 8;
 * the results are the same with any number).
 * Usage: pnpm season [--seed 1] [--seasons 1] [--workers N] [--quiet]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { loadContent, type ContentFile } from '@etoile/content';
import { ovr, runSeasonAsync, type SeasonGame, type SeasonResult } from '@etoile/core';
import { createMatchPool, defaultWorkers } from '../../../tools/lib/match-pool.ts';
import { parseSeed, teamStrength, type PlayerStats } from '@etoile/engine';

const root = new URL('../../../', import.meta.url).pathname;
const contentDir = join(root, 'content');
const files: ContentFile[] = [];
const walk = (d: string) => {
  for (const name of readdirSync(d).sort()) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith('.json'))
      files.push({
        path: relative(contentDir, p).split(sep).join('/'),
        text: readFileSync(p, 'utf8'),
      });
  }
};
walk(contentDir);
const content = loadContent(files);

const argv = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1]! : fallback;
};
const seed0 = parseSeed(opt('seed', '1'));
const seasons = Number(opt('seasons', '1'));
if (!Number.isInteger(seasons) || seasons < 1)
  throw new Error('--seasons must be a positive integer');
const quiet = argv.includes('--quiet') || seasons > 1;
const workers = Number(opt('workers', String(defaultWorkers())));
const pool = createMatchPool(contentDir, content, workers);

const teams = new Map(content.league.teams.map((t) => [t.id, t]));
const name = (id: string) => `${teams.get(id)!.name} (${id})`;
/** Team Strength Index with the display OVR (docs/05 §3, T2-01). */
const tsi = (s: SeasonResult, id: string) =>
  teamStrength(s.rosters.get(id)!, (p) => ovr(p, content.ratings));
const line = (g: SeasonGame) =>
  `${g.home} ${String(g.homeScore).padStart(2)} - ${String(g.awayScore).padEnd(2)} ${g.away}${g.match.overtime ? '  (OT)' : ''}`;

function printSeason(s: SeasonResult, seed: bigint): void {
  console.log(`${content.league.name} — season seed ${seed}\n`);
  if (!quiet)
    for (const [w, games] of s.weeks.entries()) {
      console.log(`Week ${w + 1}`);
      for (const g of games) console.log(`  ${line(g)}`);
    }
  console.log('\nStandings');
  for (const conf of content.league.conferences) {
    for (const d of conf.divisions) {
      console.log(`\n${d.name}`);
      console.log(
        `  ${'team'.padEnd(30)}${'W'.padStart(3)}${'L'.padStart(3)}${'T'.padStart(3)}${'PF'.padStart(6)}${'PA'.padStart(6)}${'seed'.padStart(6)}${'TSI'.padStart(7)}`,
      );
      for (const r of s.standings.filter((x) => x.division === d.id))
        console.log(
          `  ${name(r.team).padEnd(30)}${String(r.wins).padStart(3)}${String(r.losses).padStart(3)}${String(r.ties).padStart(3)}${String(r.pointsFor).padStart(6)}${String(r.pointsAgainst).padStart(6)}${(r.seed ? String(r.seed) : '').padStart(6)}${tsi(s, r.team).toFixed(1).padStart(7)}`,
        );
    }
  }
  console.log('\nPlayoffs');
  for (const conf of content.league.conferences)
    console.log(
      `  ${conf.name} seeds: ${s.seeds
        .get(conf.id)!
        .map((t, i) => `${i + 1} ${t}`)
        .join(', ')}`,
    );
  const label = {
    WILD_CARD: 'Wild card',
    DIVISIONAL: 'Divisional',
    CONFERENCE: 'Conference',
    BOWL: 'Étoile Bowl',
  };
  for (const r of s.playoffs)
    for (const g of r.games)
      console.log(
        `  ${label[r.round].padEnd(12)} ${line(g)}${r.round === 'BOWL' ? '  (neutral site)' : ''}`,
      );
  console.log(`Champion: ${name(s.champion)}`);
  leaders(s);
}

/** Season leaders from the regular season's statistics (docs/03 §13.4). */
function leaders(s: SeasonResult): void {
  const total = new Map<string, PlayerStats>();
  for (const g of s.weeks.flat())
    for (const [id, p] of Object.entries(g.match.stats.players)) {
      const t = total.get(id);
      if (!t) {
        total.set(id, structuredClone(p));
        continue;
      }
      for (const group of ['passing', 'rushing', 'receiving', 'defense'] as const)
        for (const [k, v] of Object.entries(p[group]) as [keyof (typeof t)[typeof group], number][])
          (t[group] as Record<string, number>)[k as string] =
            ((t[group] as Record<string, number>)[k as string] ?? 0) + v;
    }
  const top = (label: string, f: (x: PlayerStats) => number, unit: string) => {
    const best = [...total].sort((a, b) => f(b[1]) - f(a[1]) || (a[0] < b[0] ? -1 : 1))[0];
    if (best && f(best[1]) > 0)
      console.log(`  ${label.padEnd(14)}${best[0].padEnd(10)} ${f(best[1])} ${unit}`);
  };
  console.log('\nLeaders (regular season)');
  top('passing', (x) => x.passing.yards, 'yd');
  top('rushing', (x) => x.rushing.yards, 'yd');
  top('receiving', (x) => x.receiving.yards, 'yd');
  top('sacks', (x) => x.defense.sacks, '');
  top('interceptions', (x) => x.defense.int, '');
  top('tackles', (x) => x.defense.tackles, '');
}

if (seasons === 1) {
  printSeason(
    await runSeasonAsync({ content, seed: seed0, simulateMany: pool.simulateMany }),
    seed0,
  );
} else {
  const titles = new Map<string, number>();
  const wins = new Map<string, number>();
  let points = 0;
  let games = 0;
  let homeWins = 0;
  let decided = 0;
  for (let k = 0; k < seasons; k++) {
    const seed = seed0 + BigInt(k);
    const s = await runSeasonAsync({ content, seed, year: k, simulateMany: pool.simulateMany });
    titles.set(s.champion, (titles.get(s.champion) ?? 0) + 1);
    for (const r of s.standings) wins.set(r.team, (wins.get(r.team) ?? 0) + r.wins + 0.5 * r.ties);
    for (const g of s.weeks.flat()) {
      points += g.homeScore + g.awayScore;
      games++;
      if (g.winner) {
        decided++;
        if (g.winner === g.home) homeWins++;
      }
    }
    console.log(
      `season ${seed}: champion ${s.champion}, seeds ${[...s.seeds.values()].map((x) => x.join(' ')).join(' | ')}`,
    );
  }
  console.log(
    `\n${seasons} seasons | points per team per game ${(points / games / 2).toFixed(1)} | home win ${((100 * homeWins) / decided).toFixed(1)}%`,
  );
  console.log(`  ${'team'.padEnd(28)}${'wins/season'.padStart(12)}${'titles'.padStart(8)}`);
  for (const t of content.league.teams.filter((x) => wins.has(x.id)))
    console.log(
      `  ${name(t.id).padEnd(28)}${((wins.get(t.id) ?? 0) / seasons).toFixed(1).padStart(12)}${String(titles.get(t.id) ?? 0).padStart(8)}`,
    );
}
await pool.close();
