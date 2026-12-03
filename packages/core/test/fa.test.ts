import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '@etoile/engine';
import { bestOffer, faOfferScore, rosterNeeds, secondTurnDrop } from '../src/index.ts';
import { content } from './support/content.ts';

const eco = content().economy;
const ctx = { win: 0.5, time: 0.5, facilities: 0.5, ties: 0 };

describe('free agency (T4-06, docs/02 §7.4)', () => {
  it('the score weighs money 0.6 and the rest', () => {
    assert.ok(Math.abs(faOfferScore({ salary: 10, years: 2, guarantee: 50 }, 10, ctx, eco) - (0.6 + 0.15 * 0.5 + 0.15 * 0.5 + 0.05 * 0.5)) < 1e-9);
    const rich = faOfferScore({ salary: 11, years: 2, guarantee: 50 }, 10, ctx, eco);
    const winner = faOfferScore({ salary: 10, years: 2, guarantee: 50 }, 10, { ...ctx, win: 1, time: 1 }, eco);
    assert.ok(winner > rich, 'a contender that plays her beats 10% more money');
  });

  it('the best offer at or above the minimum share; ties to the lower club order', () => {
    const o = (salary: number, order: number, c = ctx) => ({ offer: { salary, years: 2, guarantee: 50 }, ctx: c, order });
    assert.equal(bestOffer([o(9, 1)], 10, eco), undefined);
    assert.equal(bestOffer([o(10, 2), o(10, 1)], 10, eco)?.order, 1);
    assert.equal(bestOffer([o(10, 1), o(12, 2)], 10, eco)?.order, 2);
  });

  it('the second turn drops the ask 5–15%', () => {
    const rng = createRng(1n, 'drop');
    for (let i = 0; i < 50; i++) {
      const d = secondTurnDrop(rng, eco);
      assert.ok(d >= 0.05 && d <= 0.15);
    }
  });

  it('needs: groups short of the ideal, most short first', () => {
    const full = ['QB', 'QB', 'RB', 'RB', 'RB', 'WR', 'WR', 'WR', 'WR', 'WR', 'TE', 'TE', 'TE',
      'OT', 'OT', 'OT', 'OG', 'OG', 'OG', 'C', 'C', 'DE', 'DE', 'DE', 'DE', 'DT', 'DT', 'DT',
      'OLB', 'OLB', 'OLB', 'ILB', 'ILB', 'ILB', 'CB', 'CB', 'CB', 'CB', 'CB', 'S', 'S', 'S', 'S', 'K', 'P'];
    assert.deepEqual(rosterNeeds(full, eco), []);
    const short = full.filter((p, i) => !(p === 'CB' && i < 37) && p !== 'QB');
    assert.deepEqual(rosterNeeds(short, eco), ['CB', 'QB']);
  });
});
