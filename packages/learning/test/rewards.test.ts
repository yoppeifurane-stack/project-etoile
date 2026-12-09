/**
 * T5-03: points, the daily cap, the rested bonus, the wallet, the date guard. T12-19: one kind of
 * points, one cap of 4,500, the old three wallets merged.
 * @see docs/02 §10.4–10.5, docs/05 §8.2
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addDays, calendarDate, calendarStep, DAY_END_MS, inDayMs, addToWallet, answerPoints, countingDay, creditDay, emptyWallet, mergeWallets, startDay, type RewardConfig } from '../src/index.ts';

const cfg = (JSON.parse(readFileSync(new URL('../../../content/learning.json', import.meta.url), 'utf8')) as { rewards: RewardConfig }).rewards;

describe('points of an answer (docs/02 §10.4)', () => {
  it('base by rating × 1.5 for typed forms (one kind of points, T12-19)', () => {
    assert.equal(answerPoints({ mode: 'RECOG', rating: 'GOOD', wasDue: true, wasNew: false }, cfg), 2);
    assert.equal(answerPoints({ mode: 'RECALL', rating: 'HARD', wasDue: true, wasNew: false }, cfg), 1.5);
    assert.equal(answerPoints({ mode: 'CONTEXT', rating: 'AGAIN', wasDue: true, wasNew: false }, cfg), 0.5);
  });
  it('a new card right the first time is 3 (× 1.5 typed); wrong is Again', () => {
    assert.equal(answerPoints({ mode: 'RECOG', rating: 'EASY', wasDue: false, wasNew: true }, cfg), 3);
    assert.equal(answerPoints({ mode: 'DICTATION', rating: 'GOOD', wasDue: false, wasNew: true }, cfg), 4.5);
    assert.equal(answerPoints({ mode: 'RECOG', rating: 'AGAIN', wasDue: false, wasNew: true }, cfg), 0.5);
  });
  it('an early card is 0 (rule 9)', () => {
    assert.equal(answerPoints({ mode: 'RECALL', rating: 'EASY', wasDue: false, wasNew: false }, cfg), 0);
  });
});

describe('the day (docs/02 §10.5)', () => {
  it('stops at the daily cap of 150', () => {
    let day = startDay('2027-01-05', '2027-01-04', cfg);
    let total = 0;
    for (let i = 0; i < 100; i++) {
      const r = creditDay(day, 2, 'STANDARD', cfg);
      day = r.day;
      total += r.earned;
    }
    assert.equal(total, 150);
    assert.equal(creditDay(day, 2, 'STANDARD', cfg).earned, 0);
  });
  it('studying yesterday gives no bonus; each missed day +25% on the first 60, up to +75%', () => {
    assert.equal(startDay('2027-01-05', '2027-01-04', cfg).restedRate, 0);
    assert.equal(startDay('2027-01-05', '2027-01-03', cfg).restedRate, 0.25);
    assert.equal(startDay('2027-01-05', '2026-12-01', cfg).restedRate, 0.75);
    assert.equal(startDay('2027-01-05', null, cfg).restedRate, 0);
    let day = startDay('2027-01-05', '2027-01-02', cfg); // 2 days missed: +50%
    let total = 0;
    for (let i = 0; i < 100; i++) {
      const r = creditDay(day, 2, 'STANDARD', cfg);
      day = r.day;
      total += r.earned;
    }
    assert.equal(total, 150 + 60 * 0.5);
  });
  it('the setting: MODEST halves, DISPLAY_ONLY earns nothing', () => {
    const day = startDay('2027-01-05', '2027-01-04', cfg);
    assert.equal(creditDay(day, 10, 'MODEST', cfg).earned, 5);
    assert.equal(creditDay(day, 10, 'DISPLAY_ONLY', cfg).earned, 0);
  });
});

describe('the date guard (docs/05 §8.2)', () => {
  it('a date put back counts on the latest day seen (its cap carries on)', () => {
    assert.equal(countingDay('2027-01-03', '2027-01-05', cfg), '2027-01-05');
    assert.equal(countingDay('2027-01-06', '2027-01-05', cfg), '2027-01-06');
    assert.equal(countingDay('2027-01-06', null, cfg), '2027-01-06');
  });
  it('a date far ahead counts (the learning calendar jumps with the game, T23-01)', () => {
    assert.equal(countingDay('2030-01-01', '2027-01-05', cfg), '2030-01-01');
  });
});

describe('the wallet (T12-19: one kind, one cap)', () => {
  it('above 4,500, points go into étoiles at 10:1', () => {
    assert.equal(cfg.walletCap, 4500);
    const { wallet, overflow } = addToWallet({ ...emptyWallet(), PT: 4490 }, 30, cfg);
    assert.equal(wallet.PT, 4500);
    assert.equal(overflow, 2);
    assert.equal(wallet.ETOILE, 2);
  });
  it('the old three wallets add up into one; above the cap into étoiles', () => {
    assert.deepEqual(mergeWallets({ IT: 1200, TD: 800, MP: 300, ETOILE: 5 }, cfg), { wallet: { PT: 2300, ETOILE: 5 }, overflow: 0 });
    assert.deepEqual(mergeWallets({ IT: 1500, TD: 1500, MP: 1500, ETOILE: 0 }, cfg), { wallet: { PT: 4500, ETOILE: 0 }, overflow: 0 });
    // Only a wallet above 4,500 (impossible before, the caps were 1,500 each) sends some to étoiles.
    assert.deepEqual(mergeWallets({ IT: 2000, TD: 1500, MP: 1500, ETOILE: 1 }, cfg), { wallet: { PT: 4500, ETOILE: 51 }, overflow: 50 });
  });
});

describe('the learning calendar (T23-01, docs/02 §10.14)', () => {
  it('dates move by whole days, never back', () => {
    assert.equal(calendarDate('2026-12-30', 3), '2027-01-02');
    assert.equal(addDays('2028-02-28', 1), '2028-02-29');
    assert.equal(calendarStep('2027-02-19', '2027-03-21'), 30);
    assert.equal(calendarStep('2027-02-19', '2027-02-10'), 0);
  });
  it('the time within a day runs with the real time and stops at 23:59', () => {
    assert.equal(inDayMs(0, 1000, 1000 + 10 * 60_000), 10 * 60_000);
    assert.equal(inDayMs(5 * 3_600_000, 0, 60_000), 5 * 3_600_000 + 60_000);
    assert.equal(inDayMs(23 * 3_600_000, 0, 5 * 3_600_000), DAY_END_MS);
  });
});
