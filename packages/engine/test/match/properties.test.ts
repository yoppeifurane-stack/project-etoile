/**
 * Invariants of whole matches over generated inputs (docs/03 §14.3): random seeds, rosters spread
 * 40–99, neutral sites, playoffs, penalty and injury settings.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CommentarySchema } from '@etoile/content';
import { createMatch, createRng, standardTeam, type MatchSetup } from '../../src/index.ts';
import { spreadTeam } from '../golden/match-golden.ts';
import { content } from '../support/content.ts';
import { forAll, type Gen } from '../support/property.ts';

const { pack, balance, rules } = content();
const commentary = CommentarySchema.parse(
  JSON.parse(
    readFileSync(new URL('../../../../content/commentary.ja.json', import.meta.url), 'utf8'),
  ),
);

const genSetup: Gen<MatchSetup> = (rng) => {
  const spread = rng.chance(0.5);
  const seed = BigInt(rng.int(1, 1_000_000_000));
  return {
    seed,
    rules,
    balance,
    commentary,
    content: pack,
    home: spread ? spreadTeam('HOME', seed + 1n) : standardTeam('HOME'),
    away: spread ? spreadTeam('AWAY', seed + 2n) : standardTeam('AWAY'),
    options: {
      playoff: rng.chance(0.3),
      ...(rng.chance(0.3) ? { neutralSite: true } : {}),
      ...(rng.chance(0.3) ? { penaltyRate: rng.uniform(0, 3) } : {}),
      ...(rng.chance(0.3) ? { injuryRate: rng.uniform(0, 4) } : {}),
    },
  };
};

describe('match invariants (docs/03 §14.3)', () => {
  it('clock, downs, ball, score, players on the field, energy, injuries', () => {
    forAll('match', genSetup, 40, (setup) => {
      const sim = createMatch(setup);
      let prev = sim.state();
      const points = { HOME: 0, AWAY: 0 };
      const out = new Set<string>();
      let lineups = 0;
      for (let play = sim.step(); play; play = sim.step()) {
        const next = sim.state();
        assert.ok(next.clock >= 0, 'clock is never negative');
        if (next.period === prev.period) assert.ok(next.clock <= prev.clock, 'clock never goes up');
        assert.ok([1, 2, 3, 4].includes(play.down), `down ${play.down}`);
        assert.ok(play.ballOn >= 0 && play.ballOn <= 100, `ball on ${play.ballOn}`);
        if (play.result.points && play.result.scoringTeam)
          points[play.result.scoringTeam] += play.result.points;
        assert.deepEqual(
          next.score,
          { HOME: points.HOME, AWAY: points.AWAY },
          'score = scoring plays',
        );
        if (play.participants) {
          lineups++;
          const home = play.participants.filter((id) => id.startsWith('HOME')).length;
          assert.equal(home, 11, 'eleven a side');
          assert.equal(play.participants.length, 22, 'eleven a side');
          for (const id of play.participants)
            assert.ok(!out.has(id), `${id} came back from an injury`);
        }
        for (const i of play.result.injuries ?? []) out.add(i.playerId);
        prev = next;
      }
      const r = sim.result();
      assert.equal(sim.state().phase, 'END');
      assert.ok(lineups > 50, `${lineups} plays with a lineup`);
      assert.ok(
        Object.values(r.endEnergy).every((e) => e >= 0 && e <= 100),
        'energy 0–100',
      );
      assert.equal(r.stats.teams.HOME.points, r.finalScore.home);
      assert.equal(r.stats.teams.AWAY.points, r.finalScore.away);
      if (setup.options.playoff) assert.notEqual(r.winner, 'TIE', 'playoffs have a winner');
    });
  });

  it('the same inputs give the same match', () => {
    forAll('determinism', genSetup, 8, (setup) => {
      const run = () => {
        const sim = createMatch(setup);
        while (sim.step());
        return sim.result().checksum;
      };
      assert.equal(run(), run());
    });
  });

  it('a setup for another engine version is refused', () => {
    assert.throws(
      () => createMatch({ ...genSetup(createRng(1n, 'x')), engineVersion: '0.0.0' }),
      /engine version mismatch/,
    );
  });
});
