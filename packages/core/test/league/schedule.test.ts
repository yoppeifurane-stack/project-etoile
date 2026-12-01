/**
 * The schedule (docs/02 §5.2): a double round robin by the circle method.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { doubleRoundRobin } from '../../src/index.ts';

const teams = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG', 'HHH'];
const weeks = doubleRoundRobin(teams, 7n);
const key = (a: string, b: string) => [a, b].sort().join('-');

describe('double round robin (docs/02 §5.2)', () => {
  it('14 weeks of 4 games; every team plays once a week', () => {
    assert.equal(weeks.length, 14);
    for (const w of weeks) {
      assert.equal(w.length, 4);
      assert.equal(new Set(w.flatMap((g) => [g.home, g.away])).size, 8);
    }
  });

  it('every pair meets twice, once at each home', () => {
    const met = new Map<string, string[]>();
    for (const g of weeks.flat())
      met.set(key(g.home, g.away), [...(met.get(key(g.home, g.away)) ?? []), g.home]);
    assert.equal(met.size, 28);
    for (const homes of met.values()) assert.equal(new Set(homes).size, 2);
  });

  it('the second half reverses the first; each team has 7 home games', () => {
    const first = new Set(
      weeks
        .slice(0, 7)
        .flat()
        .map((g) => key(g.home, g.away)),
    );
    assert.equal(first.size, 28, 'every pair once in the first half');
    for (const t of teams) assert.equal(weeks.flat().filter((g) => g.home === t).length, 7);
  });

  it('no pair plays in back-to-back weeks', () => {
    for (let w = 1; w < weeks.length; w++) {
      const prev = new Set(weeks[w - 1]!.map((g) => key(g.home, g.away)));
      for (const g of weeks[w]!) assert.ok(!prev.has(key(g.home, g.away)), `week ${w + 1}`);
    }
  });

  it('the same seed gives the same schedule; the second half order follows the seed', () => {
    assert.deepEqual(doubleRoundRobin(teams, 7n), weeks);
    const others = [1n, 2n, 3n, 4n].map((s) => JSON.stringify(doubleRoundRobin(teams, s).slice(7)));
    assert.ok(new Set(others).size > 1);
  });
});
