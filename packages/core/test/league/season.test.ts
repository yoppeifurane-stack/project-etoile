/**
 * A full season (docs/02 §5; 32 clubs from T2-21, ADR-004): schedule, standings, playoffs,
 * injuries between weeks. The bracket and determinism run on a stand-in for the match engine
 * (fast); one season runs on the engine.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hash64, type MatchResult, type MatchSetup } from '@etoile/engine';
import { runSeason, type SeasonResult } from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();

/** A stand-in match: scores from the seed, a 2-week injury now and then. */
const given: MatchSetup[] = [];
const fake = (s: MatchSetup): MatchResult => {
  given.push(s);
  const h = hash64(s.seed, 'fake');
  let home = Number(h % 41n);
  const away = Number((h >> 8n) % 41n);
  if (s.options.playoff && home === away) home += 3;
  const hurt = h % 17n === 0n ? [{ playNo: 1, playerId: s.home.players[3]!.id, weeks: 2 }] : [];
  return {
    finalScore: { home, away },
    overtime: false,
    plays: [],
    injuries: hurt,
  } as unknown as MatchResult;
};

const checks = (season: SeasonResult) => {
  it('18 weeks, 272 games, 17 per club, one bye each; standings add up', () => {
    assert.equal(season.weeks.length, 18);
    assert.equal(season.weeks.flat().length, 272);
    for (const row of season.standings) assert.equal(row.wins + row.losses + row.ties, 17);
    assert.equal(season.byes.size, 32);
    const pf = season.standings.reduce((t, r) => t + r.pointsFor, 0);
    const pa = season.standings.reduce((t, r) => t + r.pointsAgainst, 0);
    assert.equal(pf, pa);
  });

  it('7 seeds per conference; wild card, divisional, conference, a neutral Étoile Bowl', () => {
    assert.equal(season.seeds.size, 2);
    for (const s of season.seeds.values()) assert.equal(s.length, 7);
    assert.deepEqual(
      season.playoffs.map((r) => [r.round, r.games.length]),
      [
        ['WILD_CARD', 6],
        ['DIVISIONAL', 4],
        ['CONFERENCE', 2],
        ['BOWL', 1],
      ],
    );
    const firsts = [...season.seeds.values()].map((s) => s[0]!);
    const wc = season.playoffs[0]!.games.flatMap((g) => [g.home, g.away]);
    for (const t of firsts) assert.ok(!wc.includes(t), `${t} rests in the wild card round`);
    assert.ok(season.final.neutral);
    assert.equal(season.champion, season.final.winner);
    for (const r of season.playoffs)
      for (const g of r.games) assert.notEqual(g.homeScore, g.awayScore, 'playoffs have a winner');
  });
};

describe('a season on a stand-in engine (docs/02 §5, T2-21)', () => {
  const season = runSeason({ content: c, seed: 2026n, simulate: fake });
  checks(season);

  it('a player hurt for 2 weeks is left out of the next game (a bye week counts as a week)', () => {
    const hurt = season.injuries.find((i) => i.weeks === 2 && i.week < 15);
    assert.ok(hurt, 'some injury');
    const k = season.games.findIndex(
      (g) => g.week > hurt!.week && (g.home === hurt!.team || g.away === hurt!.team),
    );
    const g = season.games[k]!;
    const setup = given[k]!;
    const roster = g.home === hurt!.team ? setup.home : setup.away;
    const out = !roster.players.some((p) => p.id === hurt!.playerId);
    assert.equal(out, g.week - hurt!.week <= 2, `week ${hurt!.week} → ${g.week}`);
  });

  it('the same seed gives the same season; another year another schedule', () => {
    const again = runSeason({ content: c, seed: 2026n, simulate: fake });
    assert.deepEqual(again.standings, season.standings);
    assert.equal(again.champion, season.champion);
    const other = runSeason({ content: c, seed: 2026n, simulate: fake, year: 1 });
    assert.notDeepEqual(
      other.weeks.flat().map((g) => [g.home, g.away]),
      season.weeks.flat().map((g) => [g.home, g.away]),
    );
  });
});

describe('a season on the engine (docs/02 §5)', () => {
  const season = runSeason({ content: c, seed: 2026n });
  checks(season);

  it('a player hurt for weeks misses the next games', () => {
    const long = season.injuries.find((i) => i.weeks >= 1 && i.week < 16);
    assert.ok(long, 'some injury lasts weeks');
    const next = season.games.find(
      (g) => g.week > long!.week && (g.home === long!.team || g.away === long!.team),
    )!;
    assert.ok(!next.lineup.includes(long!.playerId), `${long!.playerId} played week ${next.week}`);
  });
});
