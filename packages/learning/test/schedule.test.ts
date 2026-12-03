/**
 * T5-02: FSRS, the automatic rating and the day's queue.
 * @see docs/02 §10.3
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CARD_STATES, dailyQueue, newCardCap, newCardMemory, rateAnswer, reviewCard, speedLines, type QueueCard, type SrsConfig } from '../src/index.ts';

const cfg = (JSON.parse(readFileSync(new URL('../../../content/learning.json', import.meta.url), 'utf8')) as { srs: SrsConfig }).srs;
const T0 = '2027-01-01T09:00:00.000Z';
const day = (n: number) => new Date(Date.parse(T0) + n * 86_400_000).toISOString();

describe('FSRS', () => {
  it('a new card is due now and in the New state', () => {
    const m = newCardMemory(T0);
    assert.equal(m.due, T0);
    assert.equal(m.state, CARD_STATES.NEW);
  });

  it('Again comes back sooner than Good, Good sooner than Easy; the same answers give the same dates', () => {
    const m = newCardMemory(T0);
    const at = (r: 'AGAIN' | 'GOOD' | 'EASY') => Date.parse(reviewCard(m, r, T0, cfg).due);
    assert.ok(at('AGAIN') < at('GOOD') && at('GOOD') < at('EASY'));
    assert.equal(reviewCard(m, 'GOOD', T0, cfg).due, reviewCard(m, 'GOOD', T0, cfg).due);
  });

  it('a word answered right every time goes out to weeks, and a lapse counts', () => {
    let m = newCardMemory(T0);
    let t = T0;
    for (let i = 0; i < 6; i++) {
      m = reviewCard(m, 'GOOD', t, cfg);
      t = m.due;
    }
    assert.equal(m.state, CARD_STATES.REVIEW);
    assert.ok(m.scheduledDays >= 14, `interval ${m.scheduledDays}`);
    const lapsed = reviewCard(m, 'AGAIN', t, cfg);
    assert.equal(lapsed.lapses, 1);
    assert.ok(Date.parse(lapsed.due) - Date.parse(t) < 86_400_000);
  });

  it('never schedules past the longest interval', () => {
    let m = newCardMemory(T0);
    let gap = 0;
    for (let i = 0; i < 30; i++) {
      const next = reviewCard(m, 'EASY', m.due, cfg);
      gap = Math.max(gap, (Date.parse(next.due) - Date.parse(m.due)) / 86_400_000);
      m = next;
    }
    assert.ok(gap <= cfg.maxIntervalDays, `gap ${gap}`);
  });
});

describe('the rating from the answer (docs/02 §10.3)', () => {
  const times = Array.from({ length: 40 }, (_, i) => 1000 + i * 100); // 1.0–4.9 s
  const lines = speedLines(times, cfg)!;

  it('the lines are the 25th and 75th percentiles of the player\'s own times', () => {
    assert.equal(lines.fast, 1900);
    assert.equal(lines.slow, 3900);
  });
  it('wrong → Again, accents only → Hard, slow → Hard, fast → Easy, else Good', () => {
    assert.equal(rateAnswer('WRONG', 500, lines), 'AGAIN');
    assert.equal(rateAnswer('ACCENT', 500, lines), 'HARD');
    assert.equal(rateAnswer('CORRECT', 4500, lines), 'HARD');
    assert.equal(rateAnswer('CORRECT', 1500, lines), 'EASY');
    assert.equal(rateAnswer('CORRECT', 2500, lines), 'GOOD');
  });
  it('with too few past times a right answer is Good', () => {
    assert.equal(speedLines(times.slice(0, cfg.speed.minSamples - 1), cfg), null);
    assert.equal(rateAnswer('CORRECT', 100, null), 'GOOD');
  });
});

describe('the day\'s queue', () => {
  const card = (cardId: number, itemId: string, mode: QueueCard['mode'], rank: number, memory = newCardMemory(T0)): QueueCard => ({ cardId, itemId, mode, rank, memory });

  it('the cap is within the setting\'s range (default 15, 5–40)', () => {
    assert.equal(newCardCap(undefined, cfg), 15);
    assert.equal(newCardCap(1, cfg), 5);
    assert.equal(newCardCap(100, cfg), 40);
  });

  it('due cards first, then new: recognition first, other forms once the word is met', () => {
    const met = reviewCard(newCardMemory(T0), 'GOOD', T0, cfg);
    const review = { ...reviewCard(met, 'GOOD', met.due, cfg) };
    const cards = [
      card(1, 'w1', 'RECOG', 1, met), // met, due in 10 min
      card(2, 'w1', 'RECALL', 1), // opens: w1 met
      card(3, 'w2', 'RECOG', 2),
      card(4, 'w2', 'RECALL', 2), // not yet: w2 not met
      card(5, 'w3', 'RECOG', 3),
      card(6, 'w0', 'RECOG', 0, review),
      { ...card(7, 'w4', 'RECOG', 4), suspended: true },
    ];
    const q = dailyQueue(cards, day(0.5), 15, 0);
    assert.deepEqual(q.due.map((c) => c.cardId), [1]);
    assert.deepEqual(q.fresh.map((c) => c.cardId), [2, 3, 5]);
    // Started today count against the cap.
    assert.deepEqual(dailyQueue(cards, day(0.5), 15, 14).fresh.map((c) => c.cardId), [2]);
    // Much later, the review card is due too, oldest first.
    assert.deepEqual(dailyQueue(cards, day(400), 15, 0).due.map((c) => c.cardId), [1, 6]);
  });
});
