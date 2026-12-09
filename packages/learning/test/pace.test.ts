/**
 * The new words' pace (T23-02, ADR-026): a day's share of the built-in words, the fraction kept,
 * up to 14 days' worth; 3 / 4 / 6 years; one round in 4 years of daily study.
 * @see docs/02 §10.14
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addDays, paceYears, roundLeft, wordsNow, wordsPerDay, wordsWaiting, type PaceConfig } from '../src/index.ts';

const cfg = (JSON.parse(readFileSync(new URL('../../../content/learning.json', import.meta.url), 'utf8')) as { pace: PaceConfig }).pace;
const WORDS = 6000;

describe('the new words\' pace (T23-02)', () => {
  it('4 years: about 4.1 words a day; 3 and 6 years more and fewer', () => {
    assert.equal(cfg.years.default, 4);
    assert.ok(Math.abs(wordsPerDay(WORDS, 4) - 4.11) < 0.01);
    assert.ok(wordsPerDay(WORDS, 3) > wordsPerDay(WORDS, 4) && wordsPerDay(WORDS, 6) < wordsPerDay(WORDS, 4));
    assert.equal(paceYears(6, cfg), 6);
    assert.equal(paceYears(5, cfg), 4, 'not a choice: the default');
    assert.equal(paceYears(undefined, cfg), 4);
  });

  it('the fraction waits: a day brings 4, the next day 8 (4.1 + 4.1)', () => {
    const per = wordsPerDay(WORDS, 4);
    const day1 = wordsWaiting({ words: 0, date: '2027-01-01' }, '2027-01-02', per, cfg);
    assert.equal(wordsNow(day1), 4);
    const day2 = wordsWaiting({ words: day1 - 4, date: '2027-01-02' }, '2027-01-03', per, cfg);
    assert.equal(wordsNow(day2), 4);
    assert.ok(day2 > 4.2, 'the fractions add up');
    assert.equal(wordsNow(wordsWaiting({ words: 0, date: '2027-01-01' }, '2027-01-03', per, cfg)), 8);
  });

  it('no more than 14 days\' worth waits; the first time starts full', () => {
    const per = wordsPerDay(WORDS, 4);
    assert.equal(cfg.bankDays, 14);
    const full = wordsWaiting({ words: 0, date: '2027-01-01' }, '2027-06-01', per, cfg);
    assert.equal(wordsNow(full), 57);
    assert.equal(wordsWaiting(null, '2027-01-01', per, cfg), full);
    // Words added by hand above the bank are kept.
    assert.equal(wordsWaiting({ words: 70, date: '2027-01-01' }, '2027-02-01', per, cfg), 70);
  });

  it('studying every day for 4 years (1,460 days) meets all 6,000 words; 6 years meets about two thirds', () => {
    const round = (years: number) => {
      const per = wordsPerDay(WORDS, years);
      let bank: { words: number; date: string } | null = null;
      let met = 0;
      let date = '2027-01-01';
      for (let d = 0; d < 1460; d++, date = addDays(date, 1)) {
        const waiting = wordsWaiting(bank, date, per, cfg);
        const take = Math.min(wordsNow(waiting), WORDS - met);
        met += take;
        bank = { words: waiting - take, date };
      }
      return met;
    };
    assert.equal(round(4), WORDS);
    const six = round(6);
    assert.ok(six > 4000 && six < 4200, `${six}`);
  });

  it('studying once a fortnight still keeps up; less often falls behind', () => {
    const per = wordsPerDay(WORDS, 4);
    const run = (every: number) => {
      let bank: { words: number; date: string } | null = { words: 0, date: '2027-01-01' };
      let met = 0;
      let date = '2027-01-01';
      for (let d = 0; d < 1460; d++, date = addDays(date, 1)) {
        if (d % every) continue;
        const waiting = wordsWaiting(bank, date, per, cfg);
        met += wordsNow(waiting);
        bank = { words: waiting - wordsNow(waiting), date };
      }
      return met;
    };
    assert.ok(run(14) > 5900, `${run(14)}`);
    assert.ok(run(28) < 3100, `${run(28)}`);
  });

  it('the time left to a round', () => {
    const per = wordsPerDay(WORDS, 4);
    assert.deepEqual(roundLeft(0, WORDS, per), { years: 4, months: 0 });
    assert.deepEqual(roundLeft(3000, WORDS, per), { years: 2, months: 0 });
    assert.deepEqual(roundLeft(WORDS, WORDS, per), { years: 0, months: 0 });
  });
});
