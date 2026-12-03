/** The expected call mix of a game plan (docs/06 §4.6; T3-08b). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { standardTeam, type TeamSnapshot } from '@etoile/engine';
import { expectedDefense, expectedOffense, PREVIEW_SITUATIONS } from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const pc = { pack: c.pack, balance: c.balance, rules: c.rules };
const team = standardTeam('HOME');
const offPlan = (passRatio: number): TeamSnapshot => ({
  ...team,
  plan: {
    passRatio,
    deepShots: 'STANDARD',
    aggression: 'STANDARD',
    featured: [],
    qbDiscretion: 'STANDARD',
    tempo: 'NORMAL',
  },
});
const sum = (xs: readonly { pct: number }[]) => xs.reduce((a, b) => a + b.pct, 0);

describe('plan preview (T3-08b)', () => {
  it('the situation shares add up to 100', () => {
    assert.equal(
      PREVIEW_SITUATIONS.reduce((a, s) => a + s.share, 0),
      100,
    );
  });

  it('offense: shares add up, 3rd down passes more, the slider moves the run share', () => {
    const base = expectedOffense(team, pc);
    assert.ok(Math.abs(sum(base.families) - 100) < 0.5);
    assert.ok(base.runPct > 20 && base.runPct < 70, String(base.runPct));
    assert.ok(base.passThirdPct > base.passEarlyPct);
    assert.ok(
      expectedOffense(offPlan(70), pc).runPct < expectedOffense(offPlan(30), pc).runPct - 10,
    );
    assert.deepEqual(expectedOffense(team, pc), base);
  });

  it('defense: shares add up; the blitz rate of the plan shows', () => {
    const plan = team.defensePlan ?? {
      blitzRate: 0.22,
      coverageLean: 'BALANCED' as const,
      shellLean: 'BALANCED' as const,
      baseFront: 'BASE_43' as const,
    };
    const low = expectedDefense({ ...team, defensePlan: { ...plan, blitzRate: 0.1 } }, pc);
    const high = expectedDefense({ ...team, defensePlan: { ...plan, blitzRate: 0.5 } }, pc);
    assert.ok(Math.abs(sum(low.coverages) - 100) < 0.5);
    assert.ok(high.blitzPct > low.blitzPct + 15, `${low.blitzPct} ${high.blitzPct}`);
    const man = expectedDefense({ ...team, defensePlan: { ...plan, coverageLean: 'MAN' } }, pc);
    const share = (p: typeof low, ids: string[]) =>
      sum(p.coverages.filter((x) => ids.includes(x.coverage)));
    assert.ok(share(man, ['C0', 'C1', 'C2M']) > share(low, ['C0', 'C1', 'C2M']));
  });
});
