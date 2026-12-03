/**
 * T5-03: points, the daily cap, the rested bonus, the wallet, the exchange, the date guard.
 * @see docs/02 §10.4–10.5, docs/05 §8.2
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addToWallet, answerPoints, countingDay, creditDay, emptyWallet, exchange, startDay, type RewardConfig } from '../src/index.ts';

const cfg = (JSON.parse(readFileSync(new URL('../../../content/learning.json', import.meta.url), 'utf8')) as { rewards: RewardConfig }).rewards;

describe('points of an answer (docs/02 §10.4)', () => {
  it('base by rating × 1.5 for typed forms; the type by form', () => {
    assert.deepEqual(answerPoints({ mode: 'RECOG', rating: 'GOOD', wasDue: true, wasNew: false }, cfg), { type: 'IT', points: 2 });
    assert.deepEqual(answerPoints({ mode: 'RECALL', rating: 'HARD', wasDue: true, wasNew: false }, cfg), { type: 'TD', points: 1.5 });
    assert.deepEqual(answerPoints({ mode: 'CONTEXT', rating: 'AGAIN', wasDue: true, wasNew: false }, cfg), { type: 'MP', points: 0.5 });
  });
  it('a new card right the first time is 3 (× 1.5 typed); wrong is Again', () => {
    assert.equal(answerPoints({ mode: 'RECOG', rating: 'EASY', wasDue: false, wasNew: true }, cfg).points, 3);
    assert.equal(answerPoints({ mode: 'DICTATION', rating: 'GOOD', wasDue: false, wasNew: true }, cfg).points, 4.5);
    assert.equal(answerPoints({ mode: 'RECOG', rating: 'AGAIN', wasDue: false, wasNew: true }, cfg).points, 0.5);
  });
  it('an early card is 0 (rule 9)', () => {
    assert.equal(answerPoints({ mode: 'RECALL', rating: 'EASY', wasDue: false, wasNew: false }, cfg).points, 0);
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
  it('a date far in the future earns nothing', () => {
    assert.equal(countingDay('2030-01-01', '2027-01-05', cfg), null);
  });
});

describe('the wallet', () => {
  it('above 1,500 of a type, points go into étoiles at 10:1', () => {
    const { wallet, overflow } = addToWallet({ ...emptyWallet(), IT: 1490 }, 'IT', 30, cfg);
    assert.equal(wallet.IT, 1500);
    assert.equal(overflow, 2);
    assert.equal(wallet.ETOILE, 2);
  });
  it('exchanges 2:1, not when short or over the cap', () => {
    const w = { ...emptyWallet(), IT: 100, TD: 1495 };
    assert.deepEqual(exchange(w, 'IT', 'MP', 30, cfg), { ...w, IT: 40, MP: 30 });
    assert.equal(exchange(w, 'IT', 'MP', 60, cfg), null);
    assert.equal(exchange(w, 'IT', 'TD', 10, cfg), null);
    assert.equal(exchange(w, 'IT', 'IT', 10, cfg), null);
  });
});
