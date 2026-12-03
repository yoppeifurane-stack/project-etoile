import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptScore,
  answerOffer,
  askingSalary,
  deadCap,
  marketValue,
  economyAt,
  rookieSalary,
  salaryCap,
  wantedYears,
} from '../src/index.ts';
import { content } from './support/content.ts';

const eco = content().economy;
const near = (a: number, b: number, d = 0.15) => Math.abs(a - b) <= d;

describe('contracts (T4-05, docs/02 §8.4)', () => {
  it('market value matches the table of docs/02 §8.4', () => {
    assert.ok(near(marketValue(70, eco), 4.0, 0.2), String(marketValue(70, eco)));
    assert.ok(near(marketValue(80, eco), 10.2, 0.2), String(marketValue(80, eco)));
    assert.ok(near(marketValue(90, eco), 20.8, 0.2), String(marketValue(90, eco)));
    assert.ok(near(marketValue(99, eco), 34.75, 0.1));
    assert.equal(marketValue(45, eco), eco.value.base);
  });

  it('the cap grows 3% a year', () => {
    assert.equal(salaryCap(0, eco), 160);
    assert.equal(salaryCap(1, eco), 164.8);
  });

  it('the ask: position, age, abilities, popularity', () => {
    const base = { ovr: 80, position: 'WR' as const, age: 27, rarities: [], popularity: 0, personality: 'LEADER' as const, morale: 60 };
    const wr = askingSalary(base, eco);
    assert.ok(askingSalary({ ...base, position: 'QB' }, eco) > wr);
    assert.ok(askingSalary({ ...base, age: 33 }, eco) < wr);
    assert.ok(askingSalary({ ...base, rarities: ['ELITE'] }, eco) > wr);
    assert.ok(askingSalary({ ...base, popularity: 100 }, eco) > wr);
    assert.equal(askingSalary({ ...base, ovr: 40, position: 'K' }, eco), eco.minSalary);
  });

  it('negotiation: accept, counter (not in the last round), reject', () => {
    const ask = 10;
    const age = 27;
    const years = wantedYears(age, eco);
    const fair = { salary: 10, years, guarantee: 50 };
    assert.equal(answerOffer(fair, ask, age, 1, eco).kind, 'ACCEPT');
    const low = { ...fair, salary: 9 };
    const a = answerOffer(low, ask, age, 1, eco);
    assert.equal(a.kind, 'COUNTER');
    if (a.kind === 'COUNTER') {
      assert.ok(a.counter.salary > 9 && a.counter.salary < 10);
      assert.equal(answerOffer(a.counter, ask, age, 2, eco).kind === 'REJECT', false);
    }
    assert.equal(answerOffer(low, ask, age, eco.negotiation.rounds, eco).kind, 'REJECT');
    assert.equal(answerOffer({ ...fair, salary: 7 }, ask, age, 1, eco).kind, 'REJECT');
    assert.ok(acceptScore({ ...fair, guarantee: 100 }, ask, age, eco) > acceptScore(fair, ask, age, eco));
    assert.ok(acceptScore({ ...fair, years: 5 }, ask, age, eco) < acceptScore(fair, ask, age, eco));
  });

  it('dead money: guaranteed unpaid years, split this season and the next', () => {
    assert.deepEqual(deadCap({ salary: 10, yearsLeft: 3, guarantee: 50 }), { now: 7.5, next: 7.5 });
    assert.deepEqual(deadCap({ salary: 10, yearsLeft: 1, guarantee: 30 }), { now: 3, next: 0 });
    assert.deepEqual(deadCap({ salary: 10, yearsLeft: 2, guarantee: 0 }), { now: 0, next: 0 });
  });

  it('rookie scale from the first pick to the last', () => {
    assert.equal(rookieSalary(1, 224, eco), 6);
    assert.equal(rookieSalary(224, 224, eco), 0.8);
    assert.ok(rookieSalary(33, 224, eco) < rookieSalary(32, 224, eco));
  });
});

describe('the economy grows with the cap (T4-14)', () => {
  it('asks, the minimum and the rookie scale × the cap ratio; the cap untouched', () => {
    const later = economyAt(eco, 1.5);
    const p = { ovr: 80, position: 'WR' as const, age: 26, rarities: [], popularity: 0, personality: 'LEADER' as const, morale: 100 };
    assert.ok(Math.abs(askingSalary(p, later) - 1.5 * askingSalary(p, eco)) < 0.02);
    assert.equal(rookieSalary(1, 224, later), 9);
    assert.equal(later.cap.first, eco.cap.first);
    assert.equal(economyAt(eco, 1), eco);
  });
});
