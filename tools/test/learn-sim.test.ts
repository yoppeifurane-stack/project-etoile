/** T23-04, T23-09: the learner of `pnpm learn-sim` — deterministic, the pace, the cards of the day up to 100, no points cap. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { builtinItems, runLearner, STUDY_WEEKDAYS } from '../learn-sim.ts';
import { createLearner, FOUR_FORMS, type LearnerConfig } from '../lib/learner.ts';

const cfg = JSON.parse(readFileSync(new URL('../../content/learning.json', import.meta.url), 'utf8')) as LearnerConfig;
const items = builtinItems().slice(0, 600);

describe('learn-sim (T23-04)', () => {
  it('the same seed, the same run; another seed, other answers', () => {
    const o = { days: 2, years: 1, pace: 4, right: 0.875, seed: 1, start: '2027-03-01' };
    const a = runLearner(items, cfg, o);
    assert.deepEqual(runLearner(items, cfg, o), a);
    assert.notDeepEqual(runLearner(items, cfg, { ...o, seed: 2 }).rows[0]!.points, a.rows[0]!.points);
  });
  it('the words come at the pace: 600 words in 4 years ≈ 150 a year, studied 1, 2 or 3 days a week alike', () => {
    for (const days of [1, 2, 3]) {
      const r = runLearner(items, cfg, { days, years: 1, pace: 4, right: 0.875, seed: 1, start: '2027-03-01' });
      // 14 days' worth wait at the start, then a year's share (one round in 4 years).
      assert.ok(Math.abs(r.rows[0]!.newWords - (600 / 4 + (600 / (4 * 365)) * 14)) < 6, `${days} days: ${r.rows[0]!.newWords}`);
      assert.equal(r.rows[0]!.sessions >= 52 * days - 1 && r.rows[0]!.sessions <= 53 * days, true);
    }
    assert.deepEqual(STUDY_WEEKDAYS[2], [2, 5]);
  });
  it('a session takes every card of the day (or the course) and earns every point: no daily cap', () => {
    // The four forms of Phase 23, to see the met words' other forms come (recognition only by default since T23-09).
    const l = createLearner(items, cfg, { years: 4, right: 1, seed: 1, start: '2027-03-01', forms: FOUR_FORMS });
    const first = l.study('2027-03-02');
    // 14 days' worth of new words (600 / 1460 a day), each its recognition card, right: 3 points each.
    assert.equal(first.newWords, 5);
    assert.equal(first.points, 15);
    const later = l.study('2027-03-09');
    assert.ok(later.reviews > 0 && later.fresh > later.newWords, 'reviews come, and the forms of the met words');
    const capped = createLearner(items, cfg, { years: 1, right: 1, seed: 1, start: '2027-03-01' });
    const r = capped.study('2027-03-02', 30);
    assert.ok(r.reviews + r.fresh <= 30);
    const big = createLearner(builtinItems(), cfg, { years: 1, right: 1, seed: 1, start: '2027-03-01' }).study('2027-03-02');
    assert.ok(big.points > 150, `no cap at 150: ${big.points}`);
  });
  it('T23-09: at most 100 a study day, the rest left for the next; 0 lifts the limit; the same each run', () => {
    const o = { days: 6, years: 1, pace: 1, right: 0.875, seed: 1, start: '2027-03-01', forms: ['RECOG', 'LISTEN'] as const };
    const a = runLearner(items, cfg, { ...o, forms: [...o.forms] });
    assert.deepEqual(runLearner(items, cfg, { ...o, forms: [...o.forms] }), a);
    const row = a.rows[0]!;
    assert.ok(row.maxSession <= 100, `${row.maxSession}`);
    assert.ok(row.sessions >= 312 && row.sessions <= 314, `6 days a week: ${row.sessions}`);
    // 600 words are few: a limit of 20 shows the reviews left for the next study day.
    const tight = runLearner(items, cfg, { ...o, forms: [...o.forms], perDayMax: 20 }).rows[0]!;
    assert.ok(tight.maxSession <= 20 && tight.maxBacklog > 0, `${tight.maxSession} ${tight.maxBacklog}`);
    const free = runLearner(items, cfg, { ...o, forms: [...o.forms], perDayMax: 0 }).rows[0]!;
    assert.ok(free.maxSession > 20 && free.maxBacklog === 0, `no limit: ${free.maxSession}`);
    assert.deepEqual(STUDY_WEEKDAYS[6], [1, 2, 3, 4, 5, 6]);
  });
});
