import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRng, type Position } from '@etoile/engine';
import {
  annualDecline,
  generatePlayer,
  growthCost,
  initialCaps,
  nextCondition,
  nextFatigue,
  nextMorale,
  nextPopularity,
  ovr,
  retirementChance,
  weeklyGrowth,
} from '../../src/index.ts';
import type { GrowthType, PotentialGrade } from '@etoile/content';
import { content } from '../support/content.ts';

const c = content();
const dev = c.development;
const POS: readonly Position[] = ['QB', 'RB', 'WR', 'TE', 'OT', 'OG', 'DE', 'DT', 'ILB', 'OLB', 'CB', 'S'];

/** Mean OVR change over one year (23 weeks, 19 with 50 snaps, then O1's decline a year older). */
function yearChange(age: number, potential: PotentialGrade, start: number, n = 60): number {
  const rng = createRng(11n, `dev-${age}-${potential}`);
  const growthType: GrowthType = 'NORMAL';
  let total = 0;
  for (let i = 0; i < n; i++) {
    const g = generatePlayer({ id: `P${i}`, position: POS[i % POS.length]!, ovr: start, age, abilities: false }, c, rng);
    const o0 = ovr(g.player, c.ratings);
    const caps = initialCaps(g.player.attrs, o0, potential, dev, rng);
    let attrs = g.player.attrs;
    let exp = {};
    for (let w = 0; w < 23; w++) {
      const r = weeklyGrowth({ age, growthType, potential, attrs, caps, exp }, w < 19 ? 50 : 0, dev);
      attrs = r.attrs;
      exp = r.exp;
    }
    attrs = annualDecline({ age: age + 1, position: g.player.position, growthType, attrs }, dev, rng);
    total += ovr({ ...g.player, attrs }, c.ratings) - o0;
  }
  return total / n;
}

describe('development (T4-03, docs/02 §6)', () => {
  it('cost rises with the value (docs/02 §6.2)', () => {
    assert.equal(growthCost(50, dev), 100);
    assert.equal(growthCost(60, dev), 100);
    assert.ok(Math.abs(growthCost(75, dev) - 100 * 2 * Math.sqrt(2)) < 1e-9);
  });

  it('meets the season goals of docs/02 §6.2', () => {
    const hi = yearChange(22, 'A', 62);
    const avg = yearChange(22, 'C', 58);
    const prime = yearChange(28, 'B', 72);
    const old = yearChange(32, 'B', 72);
    assert.ok(hi >= 4 && hi <= 8, `high potential 22: ${hi}`);
    assert.ok(avg >= 2 && avg <= 4, `average 22: ${avg}`);
    assert.ok(Math.abs(prime) <= 1, `28: ${prime}`);
    assert.ok(old <= -2 && old >= -5, `32: ${old}`);
  });

  it('never grows past the cap; experience at the cap does not pile up', () => {
    const rng = createRng(3n, 'cap');
    const g = generatePlayer({ id: 'P1', position: 'WR', ovr: 60, age: 21, abilities: false }, c, rng);
    const caps = g.player.attrs;
    const r = weeklyGrowth({ age: 21, growthType: 'NORMAL', potential: 'S', attrs: g.player.attrs, caps, exp: {} }, 200, dev);
    assert.deepEqual(r.attrs, g.player.attrs);
    for (const [k, v] of Object.entries(r.exp))
      assert.ok(v <= growthCost(g.player.attrs[k as 'SPD'], dev) + 0.01);
  });

  it('caps are at least today’s values and grow with the grade', () => {
    const rng = createRng(5n, 'caps');
    const g = generatePlayer({ id: 'P1', position: 'CB', ovr: 60, age: 22, abilities: false }, c, rng);
    const s = initialCaps(g.player.attrs, 60, 'S', dev, rng);
    const e = initialCaps(g.player.attrs, 60, 'E', dev, rng);
    const sum = (a: Record<string, number>) => Object.values(a).reduce((x, y) => x + y, 0);
    for (const k of Object.keys(s)) assert.ok(s[k as 'SPD'] >= g.player.attrs[k as 'SPD']);
    assert.ok(sum(s) > sum(e));
    // The talent thermostat's peak shift (docs/05 §7.1, T7-01) lowers the caps.
    const at = (shift: number) =>
      sum(initialCaps(g.player.attrs, 60, 'B', dev, createRng(9n, 'shift'), shift));
    assert.ok(at(-2) < at(0));
    assert.ok(at(2) > at(0));
  });

  it('retirement: none before minAge, everyone at maxAge, more with age and low OVR', () => {
    const base = { ovr: 70, seriousInjury: false, personality: 'LEADER' as const };
    assert.equal(retirementChance({ ...base, age: 29 }, dev), 0);
    assert.equal(retirementChance({ ...base, age: dev.retirement.maxAge }, dev), 1);
    assert.ok(retirementChance({ ...base, age: 36 }, dev) > retirementChance({ ...base, age: 32 }, dev));
    assert.ok(retirementChance({ ...base, age: 34, ovr: 50 }, dev) > retirementChance({ ...base, age: 34 }, dev));
  });

  it('condition moves one step at most and leans with morale', () => {
    const rng = createRng(9n, 'cond');
    let up = 0;
    let down = 0;
    for (let i = 0; i < 2000; i++) {
      const n = nextCondition('NORMAL', { morale: 90, fatigue: 0 }, dev, rng);
      assert.ok(['POOR', 'NORMAL', 'GOOD'].includes(n));
      if (n === 'GOOD') up++;
      if (n === 'POOR') down++;
    }
    assert.ok(up > down);
  });

  it('fatigue, morale and popularity stay in 0–100 and move the right way', () => {
    assert.ok(nextFatigue(50, 70, dev) > 50);
    assert.ok(nextFatigue(50, 0, dev) < 50);
    assert.equal(nextFatigue(5, 0, dev), 0);
    const w = { personality: 'FIERY' as const, starter: true, snapShare: 0.9 };
    assert.ok(nextMorale(60, { ...w, result: 'W' }, dev) > nextMorale(60, { ...w, result: 'L' }, dev));
    assert.ok(nextMorale(60, { ...w, snapShare: 0.1 }, dev) < 60);
    assert.ok(nextMorale(60, { ...w, personality: 'EASYGOING', snapShare: 0.1 }, dev) > nextMorale(60, { ...w, snapShare: 0.1 }, dev));
    const quiet = { touchdowns: 0, win: false, playoffWin: false, playerOfWeek: false, seasonAwards: 0 };
    assert.ok(nextPopularity(50, quiet, dev) < 50);
    assert.ok(nextPopularity(50, { ...quiet, touchdowns: 2, playerOfWeek: true }, dev) > 50);
    assert.equal(nextPopularity(100, { ...quiet, seasonAwards: 5 }, dev), 100);
  });
});
