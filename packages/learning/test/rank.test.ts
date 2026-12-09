/**
 * T12-07: the French rank (words learned → A1–C1), today's goal and the forms' buttons.
 * @see docs/02 §10.10
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { answerPoints, courseOffers, dayGoal, frenchRank, isLearned, modeOffers, rankedUp, type CourseConfig, type RankConfig, type RewardConfig } from '../src/index.ts';

const json = JSON.parse(readFileSync(new URL('../../../content/learning.json', import.meta.url), 'utf8')) as {
  rank: RankConfig;
  rewards: RewardConfig;
  goal: { emptyDayAnswers: number };
  courses: CourseConfig;
};

describe('a word learned (docs/02 §10.10)', () => {
  it('the recognition card in Review with enough stability', () => {
    assert.equal(isLearned({ state: 2, stability: 3 }, json.rank), true);
    assert.equal(isLearned({ state: 2, stability: 2.9 }, json.rank), false);
    assert.equal(isLearned({ state: 1, stability: 9 }, json.rank), false);
    assert.equal(isLearned({ state: 3, stability: 9 }, json.rank), false);
  });
});

describe('the French rank', () => {
  it('steps at 500, 1,200, 2,200 and 3,500 words', () => {
    assert.deepEqual(frenchRank(0, json.rank), { cefr: 'A1', learned: 0, next: { cefr: 'A2', words: 500 }, toNext: 500, progress: 0 });
    assert.equal(frenchRank(499, json.rank).cefr, 'A1');
    assert.equal(frenchRank(500, json.rank).cefr, 'A2');
    const b1 = frenchRank(1700, json.rank);
    assert.equal(b1.cefr, 'B1');
    assert.equal(b1.toNext, 500);
    assert.equal(b1.progress, 0.5);
    assert.deepEqual(frenchRank(4000, json.rank), { cefr: 'C1', learned: 4000, toNext: 0, progress: 1 });
  });
  it('a rank-up only from a lower step seen before', () => {
    assert.equal(rankedUp('A1', 'A2', json.rank), true);
    assert.equal(rankedUp('A2', 'A2', json.rank), false);
    assert.equal(rankedUp('B1', 'A2', json.rank), false);
    assert.equal(rankedUp(null, 'B1', json.rank), false);
  });
});

describe("today's goal", () => {
  it("every card of today; met when none wait after answering", () => {
    assert.deepEqual(dayGoal(0, 30, json.goal), { done: 0, target: 30, met: false });
    assert.deepEqual(dayGoal(12, 18, json.goal), { done: 12, target: 30, met: false });
    assert.deepEqual(dayGoal(30, 0, json.goal), { done: 30, target: 30, met: true });
  });
  it('a day with no card asks 10 answers', () => {
    assert.deepEqual(dayGoal(0, 0, json.goal), { done: 0, target: 10, met: false });
  });
});

describe("the forms' buttons", () => {
  const cards = [
    { mode: 'RECOG' as const, isNew: false },
    { mode: 'RECOG' as const, isNew: true },
    { mode: 'RECALL' as const, isNew: false },
  ];
  it("each form's cards and the points if all are right (one kind of points, T12-19)", () => {
    const o = modeOffers(['RECOG', 'RECALL', 'LISTEN'], cards, 'STANDARD', json.rewards);
    assert.deepEqual(o, [
      { mode: 'RECOG', cards: 2, points: 5 },
      { mode: 'RECALL', cards: 1, points: 3 },
      { mode: 'LISTEN', cards: 0, points: 0 },
    ]);
  });
  it('× the bonus strength; no daily cap (T23-04)', () => {
    assert.equal(modeOffers(['RECOG'], cards, 'MODEST', json.rewards)[0]!.points, 3);
    assert.equal(modeOffers(['RECOG'], cards, 'DISPLAY_ONLY', json.rewards)[0]!.points, 0);
  });
});

describe('the courses of the start (T18-02)', () => {
  const queue = (n: number) => Array.from({ length: n }, (_, i) => ({ mode: (i % 2 ? 'RECALL' : 'RECOG') as 'RECALL' | 'RECOG', isNew: i % 3 === 0 }));
  const topics = { progress: 5, held: 0, perTopic: 8, cap: 6 };
  it('each course takes the first cards; its points are the answers’ own points if all are right', () => {
    const q = queue(40);
    const [short, long] = courseOffers(q, 'STANDARD', json.rewards, json.courses, topics);
    assert.equal(short!.cards, 10);
    assert.equal(long!.cards, 30);
    const sum = (n: number) => q.slice(0, n).reduce((s, c) => s + answerPoints({ mode: c.mode, rating: 'GOOD', wasDue: !c.isNew, wasNew: c.isNew }, json.rewards), 0);
    assert.equal(short!.points, Math.round(sum(10)));
    assert.equal(long!.points, Math.round(sum(30)));
    // Topics: from 5 toward the next, 10 right make 1 (15 → 1), 30 make 4 (35 → 4).
    assert.equal(short!.topics, 1);
    assert.equal(long!.topics, 4);
  });
  it('the longer course is recommended from 20 cards left, else the shorter', () => {
    assert.deepEqual(courseOffers(queue(20), 'STANDARD', json.rewards, json.courses, topics).map((c) => c.recommended), [false, true, false]);
    assert.deepEqual(courseOffers(queue(19), 'STANDARD', json.rewards, json.courses, topics).map((c) => c.recommended), [true, false, false]);
  });
  it('「今日の分を全部」 (T23-02): every card of today, its points and topics the same way, minutes estimated', () => {
    const q = queue(120);
    const offers = courseOffers(q, 'STANDARD', json.rewards, json.courses, topics);
    const all = offers.at(-1)!;
    assert.equal(all.all, true);
    assert.equal(all.cards, 120);
    assert.equal(all.minutes, 12);
    const sum = q.reduce((s, c) => s + answerPoints({ mode: c.mode, rating: 'GOOD', wasDue: !c.isNew, wasNew: c.isNew }, json.rewards), 0);
    assert.equal(all.points, Math.round(sum));
    assert.equal(all.topics, 6, 'within the cap of the test');
  });
  it("the strength and the topics' cap; fewer cards than the course; no daily cap (T23-04)", () => {
    const [short] = courseOffers(queue(4), 'STANDARD', json.rewards, json.courses, { ...topics, held: 6 });
    assert.equal(short!.cards, 4);
    assert.equal(short!.points, Math.round(queue(4).reduce((a, c) => a + answerPoints({ mode: c.mode, rating: 'GOOD', wasDue: !c.isNew, wasNew: c.isNew }, json.rewards), 0)));
    assert.equal(short!.topics, 0);
    assert.equal(courseOffers(queue(40), 'DISPLAY_ONLY', json.rewards, json.courses, topics)[0]!.points, 0);
  });
});
