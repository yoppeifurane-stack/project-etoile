/**
 * The simple league roster (T1-26): the standard roster's shape with the team's tendencies.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { LeagueTeam } from '@etoile/content';
import { leagueRoster, ovr } from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
import { standardTeam } from '@etoile/engine';

const team: LeagueTeam = {
  id: 'NYV',
  name: 'New York Valkyries',
  city: 'New York',
  nickname: 'Valkyries',
  division: 'SOL_E',
  main: true,
  personality: 'POWERHOUSE',
  colors: { primary: '#0B2545', secondary: '#A5ACAF' },
  roster: { level: 74, groups: { QB: 5, OL: -3 }, depthGap: 6 },
  coach: 60,
  plan: {
    passRatio: 55,
    deepShots: 'HIGH',
    aggression: 'AGGRESSIVE',
    blitzRate: 0.3,
    coverageLean: 'MAN',
    baseFront: 'BASE_34',
  },
};
const r = leagueRoster(team, 9n);
const mean = (ids: string[]) => {
  const ps = r.players.filter((p) => ids.includes(p.id));
  return (
    ps.reduce(
      (t, p) =>
        t + Object.values(p.attrs).reduce((a, b) => a + b, 0) / Object.values(p.attrs).length,
      0,
    ) / ps.length
  );
};

describe('league roster (T1-26)', () => {
  it('has the standard shape: 45 players with team-prefixed ids and a full depth chart', () => {
    const std = standardTeam('NYV');
    assert.equal(r.id, 'NYV');
    assert.deepEqual(
      r.players.map((p) => p.id),
      std.players.map((p) => p.id),
    );
    assert.deepEqual(r.depth, std.depth);
  });

  it('starters near the level plus the group offset; backups lower by the depth gap', () => {
    assert.ok(Math.abs(mean(['NYV-QB1']) - 79) < 3, `QB1 ${mean(['NYV-QB1'])}`);
    assert.ok(Math.abs(mean(['NYV-OT1', 'NYV-OT2', 'NYV-OG1', 'NYV-OG2', 'NYV-C1']) - 71) < 2);
    assert.ok(Math.abs(mean(['NYV-CB1', 'NYV-CB2', 'NYV-S1', 'NYV-S2']) - 74) < 2);
    assert.ok(mean(['NYV-QB2']) < mean(['NYV-QB1']) - 3);
  });

  it('every attribute is 40–99; coaches and plans come from the league file', () => {
    assert.ok(
      r.players.every((p) =>
        Object.values(p.attrs).every((a) => Number.isInteger(a) && a >= 40 && a <= 99),
      ),
    );
    assert.equal(r.coach!.offPlaycalling, 60);
    assert.equal(r.plan!.passRatio, 55);
    assert.equal(r.plan!.aggression, 'AGGRESSIVE');
    assert.equal(r.defensePlan!.blitzRate, 0.3);
    assert.equal(r.defensePlan!.baseFront, 'BASE_34');
  });

  it('the same seed gives the same roster; another seed another', () => {
    assert.deepEqual(leagueRoster(team, 9n), r);
    assert.notDeepEqual(leagueRoster(team, 10n).players, r.players);
  });
});

describe('league roster with player generation (T2-11)', () => {
  const g = leagueRoster(team, 9n, c.positions, c);
  it('keeps the shape; players get OVRs near the level, names, abilities and fit', () => {
    assert.deepEqual(
      g.players.map((p) => p.id),
      r.players.map((p) => p.id),
    );
    const qb = g.players.find((p) => p.id === 'NYV-QB1')!;
    assert.ok(Math.abs(ovr(qb, c.ratings) - 79) <= 8, `${ovr(qb, c.ratings)}`);
    assert.ok(g.players.every((p) => typeof p.name === 'string' && p.name.includes(' ')));
    assert.ok(g.players.some((p) => p.abilities.length > 0));
    assert.ok(g.players.every((p) => (p.fit[p.position] ?? 0) === 100));
    assert.deepEqual(leagueRoster(team, 9n, c.positions, c), g);
  });
});

describe('every club of the league makes a roster (ADR-004, T2-18)', () => {
  it('32 clubs, 45 players each, ids prefixed by the club, none shared', () => {
    const all = c.league.teams.map((t) => leagueRoster(t, 3n));
    assert.equal(all.length, 32);
    const ids = new Set<string>();
    for (const [i, t] of all.entries()) {
      assert.equal(t.players.length, 45);
      for (const p of t.players) {
        assert.ok(p.id.startsWith(`${c.league.teams[i]!.id}-`), p.id);
        assert.ok(!ids.has(p.id), p.id);
        ids.add(p.id);
      }
    }
  });
});
