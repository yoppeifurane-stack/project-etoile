/**
 * A full season (docs/02 §5, T1-26): schedule, standings, playoffs, injuries between weeks.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { loadContent, type ContentFile } from '@etoile/content';
import { runSeason } from '../../src/index.ts';

const dir = new URL('../../../../content/', import.meta.url).pathname;
const files: ContentFile[] = [];
const walk = (d: string) => {
  for (const name of readdirSync(d).sort()) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith('.json'))
      files.push({ path: relative(dir, p).split(sep).join('/'), text: readFileSync(p, 'utf8') });
  }
};
walk(dir);
const c = loadContent(files);
const season = runSeason({ content: c, seed: 2026n });

describe('a season (docs/02 §5)', () => {
  it('14 weeks of 4 games, 14 games per team; standings add up', () => {
    assert.equal(season.weeks.length, 14);
    assert.ok(season.weeks.every((w) => w.length === 4));
    for (const row of season.standings) assert.equal(row.wins + row.losses + row.ties, 14);
    const pf = season.standings.reduce((t, r) => t + r.pointsFor, 0);
    const pa = season.standings.reduce((t, r) => t + r.pointsAgainst, 0);
    assert.equal(pf, pa);
  });

  it('four seeds, semifinals 1–4 and 2–3 at the higher seed, a final at a neutral site', () => {
    const [s1, s2, s3, s4] = season.seeds;
    assert.equal(season.seeds.length, 4);
    assert.deepEqual(
      season.semifinals.map((g) => [g.home, g.away]),
      [
        [s1, s4],
        [s2, s3],
      ],
    );
    const winners = season.semifinals.map((g) => g.winner);
    assert.deepEqual([season.final.home, season.final.away].sort(), [...winners].sort());
    assert.ok(season.final.neutral);
    assert.equal(season.champion, season.final.winner);
    for (const g of [...season.semifinals, season.final])
      assert.notEqual(g.homeScore, g.awayScore, 'playoffs have a winner');
  });

  it('a player hurt for weeks misses the next games', () => {
    const long = season.injuries.find((i) => i.weeks >= 1 && i.week < 13);
    assert.ok(long, 'some injury lasts weeks');
    const next = season.games.find(
      (g) => g.week === long!.week + 1 && (g.home === long!.team || g.away === long!.team),
    )!;
    assert.ok(
      !next.lineup.includes(long!.playerId),
      `${long!.playerId} played week ${long!.week + 1}`,
    );
  });

  it('the same seed gives the same season', () => {
    const again = runSeason({ content: c, seed: 2026n });
    assert.deepEqual(again.standings, season.standings);
    assert.equal(again.champion, season.champion);
  });
});
