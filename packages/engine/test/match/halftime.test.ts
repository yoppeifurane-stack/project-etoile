/** Halftime: the match stops after the first half and takes a new plan (docs/06 §5.5, ADR-005; T3-09a). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createMatch,
  DEFAULT_OFFENSE_PLAN,
  simulateMatch,
  standardTeam,
  type MatchSetup,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const setup = (seed: bigint): MatchSetup => ({
  seed,
  rules: c.rules,
  balance: c.balance,
  commentary: c.commentary,
  content: c.pack,
  epTable: c.epTable,
  abilityDefs: c.abilities,
  home: standardTeam('HOME'),
  away: standardTeam('AWAY'),
  options: { playoff: false },
});
const finish = (m: ReturnType<typeof createMatch>) => {
  while (m.step()) {
    // to the end
  }
  return m.result();
};
const homePassShare = (plays: readonly { offense: string; kind: string; period: number }[]) => {
  const mine = plays.filter((p) => p.offense === 'HOME' && p.period >= 3 && p.kind !== 'KICKOFF');
  return (
    mine.filter((p) => p.kind === 'PASS').length /
    mine.filter((p) => p.kind === 'PASS' || p.kind === 'RUN').length
  );
};

describe('halftime (T3-09a)', () => {
  it('stops after the first half; going on gives the same match as playing it through', () => {
    for (const seed of [1n, 2n, 3n]) {
      const m = createMatch(setup(seed));
      assert.equal(m.atHalftime(), false);
      const first = m.playFirstHalf();
      assert.ok(first.length > 50);
      assert.ok(first.every((p) => p.period <= 2));
      assert.equal(m.atHalftime(), true);
      assert.equal(m.state().period, 3);
      const r = finish(m);
      assert.equal(r.checksum, simulateMatch(setup(seed)).checksum);
      assert.equal(r.halftimeAdjustments, undefined);
    }
  });

  it('stops at halftime also when a play itself ends the 2nd quarter (40 seeds; T3-09c)', () => {
    for (let seed = 1n; seed <= 40n; seed++) {
      const m = createMatch(setup(seed));
      const first = m.playFirstHalf();
      assert.ok(
        first.every((p) => p.period <= 2),
        `seed ${seed}: a play after halftime`,
      );
      assert.equal(m.atHalftime(), true, `seed ${seed}`);
      assert.equal(m.step()!.period, 3, `seed ${seed}`);
      assert.equal(finish(m).checksum, simulateMatch(setup(seed)).checksum, `seed ${seed}`);
    }
  });

  it('a plan can change only at halftime', () => {
    const m = createMatch(setup(4n));
    assert.throws(() => m.adjustPlan('HOME', {}), /halftime/);
    m.playFirstHalf();
    m.step();
    assert.equal(m.atHalftime(), false);
    assert.throws(() => m.adjustPlan('HOME', {}), /halftime/);
  });

  it('a new plan changes the second half only, the same way every time', () => {
    const run = (passRatio: number) => {
      const m = createMatch(setup(5n));
      const first = m.playFirstHalf();
      m.adjustPlan('HOME', { plan: { ...DEFAULT_OFFENSE_PLAN, passRatio } });
      return { first, r: finish(m) };
    };
    const air = run(70);
    const ground = run(30);
    assert.deepEqual(air.first, ground.first);
    assert.equal(air.r.checksum, run(70).r.checksum);
    assert.ok(homePassShare(air.r.plays) > homePassShare(ground.r.plays));
    assert.deepEqual(air.r.halftimeAdjustments, [
      { side: 'HOME', plan: { ...DEFAULT_OFFENSE_PLAN, passRatio: 70 } },
    ]);
  });
});
