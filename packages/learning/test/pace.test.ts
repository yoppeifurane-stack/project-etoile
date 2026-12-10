/**
 * The new words' pace (T23-02, ADR-026): a day's share of the built-in words, the fraction kept,
 * up to 14 days' worth; 3 / 4 / 6 years; one round in 4 years of daily study.
 * @see docs/02 §10.14
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CARD_STATES,
  addDays,
  dayLimit,
  newCardMemory,
  paceYears,
  roundLeft,
  todaysQueue,
  wordsNow,
  wordsPerDay,
  wordsWaiting,
  type DayLimit,
  type PaceConfig,
  type QueueCard,
} from '../src/index.ts';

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

describe('a study day of 100 questions (T23-09, ADR-028)', () => {
  const T = '2027-06-01T20:00:00.000Z';
  const fresh = newCardMemory('2027-01-01T00:00:00.000Z');
  /** A card already met, due `ago` days before T (older first). */
  const dueCard = (cardId: number, ago: number): QueueCard => ({
    cardId,
    itemId: `d${cardId}`,
    mode: 'RECOG',
    rank: cardId,
    memory: { ...fresh, state: CARD_STATES.REVIEW, due: new Date(Date.parse(T) - ago * 86_400_000).toISOString() },
  });
  const newWord = (cardId: number, rank: number): QueueCard => ({ cardId, itemId: `n${rank}`, mode: 'RECOG', rank, memory: fresh });
  const ids = (q: { due: QueueCard[]; fresh: QueueCard[] }) => [...q.due, ...q.fresh].map((c) => c.cardId);
  const limit = (o: Partial<DayLimit> = {}): DayLimit => ({ max: 100, words: 5, forms: 5, ...o });

  it('stops at 100: the day\'s words, the oldest due cards, then the words waiting', () => {
    const due = Array.from({ length: 150 }, (_, i) => dueCard(i + 1, 150 - i)); // card 1 the oldest
    const words = Array.from({ length: 40 }, (_, i) => newWord(1000 + i, i + 1));
    const q = todaysQueue([...words, ...due], T, 40, limit());
    assert.equal(q.due.length + q.fresh.length, 100);
    assert.deepEqual(q.fresh.map((c) => c.cardId), [1000, 1001, 1002, 1003, 1004], 'the day\'s 5 new words come first');
    assert.deepEqual(q.due.map((c) => c.cardId), Array.from({ length: 95 }, (_, i) => i + 1), 'then the oldest due');
    // The rest waits: the next study day takes the next oldest first.
    const next = todaysQueue([...words.slice(5), ...due.slice(95)], T, 35, limit());
    assert.deepEqual(next.due.slice(0, 3).map((c) => c.cardId), [96, 97, 98]);
  });

  it('a light day: every card, the words waiting fill the room; under 100 is fine', () => {
    const due = Array.from({ length: 30 }, (_, i) => dueCard(i + 1, 30 - i));
    const words = Array.from({ length: 57 }, (_, i) => newWord(1000 + i, i + 1));
    const q = todaysQueue([...words, ...due], T, 57, limit());
    assert.equal(q.due.length, 30);
    assert.equal(q.fresh.length, 57);
    const small = todaysQueue(due.slice(0, 3), T, 0, limit());
    assert.deepEqual(ids(small), [1, 2, 3]);
  });

  it('the other forms of met words count, as many as the day\'s words first', () => {
    const met = { ...fresh, state: CARD_STATES.REVIEW, due: '2027-12-01T00:00:00.000Z' };
    const cards: QueueCard[] = [];
    for (let i = 0; i < 20; i++) {
      cards.push({ cardId: 2000 + i, itemId: `m${i}`, mode: 'RECOG', rank: i, memory: met });
      cards.push({ cardId: 3000 + i, itemId: `m${i}`, mode: 'LISTEN', rank: i, memory: fresh });
    }
    const due = Array.from({ length: 120 }, (_, i) => dueCard(i + 1, 120 - i));
    const words = Array.from({ length: 10 }, (_, i) => newWord(1000 + i, 100 + i));
    const q = todaysQueue([...cards, ...due, ...words], T, 10, limit({ words: 5, forms: 5 }));
    assert.equal(q.due.length + q.fresh.length, 100);
    assert.equal(q.fresh.filter((c) => c.mode === 'LISTEN').length, 5, '5 forms');
    assert.equal(q.fresh.filter((c) => c.mode === 'RECOG').length, 5, '5 words');
    assert.equal(q.due.length, 90);
  });

  it('the cards graded today count; a miss due again the same day comes free', () => {
    const due = Array.from({ length: 150 }, (_, i) => dueCard(i + 1, 150 - i));
    const answered = new Set(Array.from({ length: 95 }, (_, i) => 500 + i)); // 95 already today
    answered.add(1); // card 1 missed earlier today, due again
    const q = todaysQueue(due, T, 0, limit({ answered }));
    assert.deepEqual(ids(q), [1, 2, 3, 4, 5], 'the miss again, then 96 → 100');
    assert.deepEqual(ids(todaysQueue(due, T, 0, limit({ answered: new Set(Array.from({ length: 100 }, (_, i) => 500 + i)) }))), [], 'a full day: none');
  });

  it('the day\'s limit from the pace: the share rounded up, as many forms a word', () => {
    const per = wordsPerDay(6160, 4);
    assert.deepEqual(dayLimit(per, ['RECOG', 'LISTEN'], cfg), { max: 100, words: 5, forms: 5 });
    assert.deepEqual(dayLimit(per, ['RECOG'], cfg), { max: 100, words: 5, forms: 0 });
    assert.deepEqual(dayLimit(per, ['LISTEN'], cfg), { max: 100, words: 0, forms: 0 }, 'no recognition: no new word');
    assert.equal(cfg.perDayMax, 100);
  });
});
