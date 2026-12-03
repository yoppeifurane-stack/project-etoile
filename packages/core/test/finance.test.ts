import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aiFacilityChoice,
  capFloorFine,
  completionTurn,
  injuryRateOf,
  merchIncome,
  popularityAfter,
  recoveredWeeks,
  scoutingFactor,
  settleCash,
  revenueSharing,
  ownerInjection,
  sponsorIncome,
  ticketIncome,
  turnLedger,
  upgradeOf,
  type FacilityLevels,
  type TurnBook,
} from '../src/index.ts';
import { content } from './support/content.ts';

const f = content().finance;
const levels: FacilityLevels = { TRAINING: 2, MEDICAL: 2, ANALYTICS: 2, STADIUM: 3, ACADEMY: 2 };
const book = (o: Partial<TurnBook> = {}): TurnBook => ({
  turnCode: 'W1',
  turnsPerYear: 31,
  scale: 1,
  market: 3,
  popularity: 50,
  winShare: 0.5,
  levels,
  homeGames: 0,
  payroll: 150,
  playerPopularity: [60, 50, 40],
  scoutingBudget: 4,
  loan: 0,
  prize: 0,
  fine: 0,
  ...o,
});
const sum = (b: TurnBook) => turnLedger(b, f).reduce((t, e) => t + e.amount, 0);

describe('finance (T4-10, docs/02 §8)', () => {
  it('income in the ranges of §8.2', () => {
    const t = (o: { stadiumLevel: number; popularity: number; winShare: number }) => 8.5 * ticketIncome(o, f);
    assert.ok(t({ stadiumLevel: 1, popularity: 40, winShare: 0.3 }) >= 18);
    assert.ok(t({ stadiumLevel: 3, popularity: 50, winShare: 0.5 }) > 27);
    assert.ok(t({ stadiumLevel: 5, popularity: 80, winShare: 0.8 }) <= 53);
    assert.equal(sponsorIncome(1, 10, f), 15);
    assert.ok(sponsorIncome(5, 99, f) > 40 && sponsorIncome(5, 99, f) <= 45);
    assert.ok(merchIncome([], f) === f.income.merch.base && merchIncome(Array(20).fill(100), f) === 40);
    assert.ok(merchIncome([90, 10], f) > merchIncome([50, 50], f), 'the top player counts most');
  });

  it('a year of turns: the regular season carries media, sponsors, salary; every turn the fixed costs', () => {
    const w = turnLedger(book(), f);
    assert.deepEqual(w.map((e) => e.category).sort(), ['FACILITY_UPKEEP', 'MEDIA', 'MERCH', 'SALARY', 'SCOUTING', 'SPONSOR', 'STADIUM', 'STAFF']);
    const o = turnLedger(book({ turnCode: 'O3' }), f);
    assert.deepEqual(o.map((e) => e.category).sort(), ['FACILITY_UPKEEP', 'SCOUTING', 'STADIUM', 'STAFF']);
    const year = Array.from({ length: 31 }, (_, i) => (i < 9 ? 'O1' : i < 27 ? 'W1' : 'PO1'));
    const fixed = year.reduce((t, c) => t + turnLedger(book({ turnCode: c, payroll: 0, playerPopularity: [] }), f).filter((e) => e.amount < 0).reduce((a, e) => a + e.amount, 0), 0);
    // staff 20 + upkeep (4 × 1.5 + 2) + scouting 4 + stadium 10
    assert.ok(Math.abs(fixed + 42) < 0.01, String(fixed));
    assert.ok(sum(book({ homeGames: 1 })) > sum(book()));
    assert.ok(sum(book({ loan: 50 })) < sum(book()));
    assert.ok(sum(book({ scale: 1.03 })) !== sum(book()));
  });

  it('loan: borrowed to the limit, repaid from spare cash; beyond it the crisis', () => {
    assert.deepEqual(settleCash(-20, 0, f), { cash: 0, loan: 20, crisis: false });
    assert.deepEqual(settleCash(15, 20, f), { cash: 0, loan: 5, crisis: false });
    assert.deepEqual(settleCash(-20, 40, f), { cash: -10, loan: 50, crisis: true });
    assert.deepEqual(settleCash(30, 0, f), { cash: 30, loan: 0, crisis: false });
    assert.equal(capFloorFine(120, 160, 0.85), 16);
    assert.equal(capFloorFine(150, 160, 0.85), 0);
  });

  it('revenue sharing (T4-17): the pool is split equally and nets to zero', () => {
    const net = revenueSharing(new Map([['B', 60], ['A', 100], ['C', 80]]), f);
    const share = f.sharing.share;
    assert.ok(Math.abs(net.get('A')! - (80 * share - 100 * share)) < 1e-6);
    assert.ok(Math.abs(net.get('B')! - (80 * share - 60 * share)) < 1e-6);
    assert.equal(net.get('C'), 0);
    assert.ok(Math.abs([...net.values()].reduce((a, b) => a + b, 0)) < 1e-6);
    assert.equal(revenueSharing(new Map(), f).size, 0);
  });

  it('the owner injection (T4-17): only in the crisis; the loan falls below its limit', () => {
    assert.equal(ownerInjection(-10, 40, f), 0);
    assert.equal(ownerInjection(5, 50, f), 0);
    const m = ownerInjection(-12, 50, f, 1.1);
    assert.ok(Math.abs(m - (12 + f.owner.cushion * 1.1)) < 1e-6);
    const s = settleCash(-12 + m, 50, f);
    assert.equal(s.crisis, false);
    assert.ok(s.loan < f.loan.max);
  });

  it('facilities: cost, time (the stadium over an off-season), effects', () => {
    assert.deepEqual(upgradeOf('TRAINING', 1, f), { to: 2, cost: 15, weeks: 4 });
    assert.equal(upgradeOf('TRAINING', 5, f), undefined);
    assert.equal(completionTurn('MEDICAL', 4, 40, 31, 8), 44);
    assert.equal(completionTurn('STADIUM', 8, 31, 31, 8), 39, 'ordered at O1: done at P1');
    assert.equal(completionTurn('STADIUM', 8, 32, 31, 8), 70, 'later: next year’s P1');
    assert.equal(recoveredWeeks(4, 5, f), 3);
    assert.equal(recoveredWeeks(1, 5, f), 1);
    assert.equal(recoveredWeeks(99, 5, f), 99);
    assert.equal(injuryRateOf(1, f), 1);
    assert.equal(injuryRateOf(5, f), 0.85);
    assert.ok(scoutingFactor(5, 8, f) > scoutingFactor(1, 2, f));
    assert.equal(scoutingFactor(1, 4, f), 1);
  });

  it('popularity and the AI investment', () => {
    assert.ok(popularityAfter(50, { winShare: 0.8, playoffs: true, champion: true }, f) > 60);
    assert.ok(popularityAfter(50, { winShare: 0.2, playoffs: false, champion: false }, f) < 50);
    assert.equal(popularityAfter(90, { winShare: 0.5, playoffs: false, champion: false }, f), 86);
    assert.equal(aiFacilityChoice(levels, 'CONTEND', 100, false, f), 'TRAINING');
    assert.equal(aiFacilityChoice(levels, 'REBUILD', 100, false, f), 'ACADEMY');
    assert.equal(aiFacilityChoice(levels, 'CONTEND', 100, true, f), undefined);
    assert.equal(aiFacilityChoice(levels, 'CONTEND', 40, false, f), 'MEDICAL', 'the next it can afford');
    assert.equal(aiFacilityChoice(levels, 'CONTEND', 30, false, f), undefined);
  });
});
