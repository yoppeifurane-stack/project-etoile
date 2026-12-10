/** T19-05: the learning's tailwind — the stock and its cap, the week's draw, the percent, D-09. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tailwindCredit, tailwindDraw, tailwindPct, type TailwindConfig } from '../src/index.ts';

const cfg: TailwindConfig = { perWeek: 50, cap: 100, maxPct: 10, strength: { STANDARD: 1, MODEST: 0.5, DISPLAY_ONLY: 0 } };

describe('the tailwind (T19-05, docs/02 §17.2)', () => {
  it('a graded right answer adds one, up to the cap; a wrong one nothing', () => {
    assert.equal(tailwindCredit(0, true, cfg), 1);
    assert.equal(tailwindCredit(5, false, cfg), 5);
    assert.equal(tailwindCredit(100, true, cfg), 100);
    let s = 0;
    for (let i = 0; i < 150; i++) s = tailwindCredit(s, true, cfg);
    assert.equal(s, 100, 'two weeks at most');
  });
  it('a week draws up to perWeek; the percent is in proportion, +10% at 50', () => {
    assert.deepEqual(tailwindDraw(100, 'STANDARD', cfg), { use: 50, pct: 10 });
    assert.deepEqual(tailwindDraw(20, 'STANDARD', cfg), { use: 20, pct: 4 });
    assert.deepEqual(tailwindDraw(0, 'STANDARD', cfg), { use: 0, pct: 0 });
  });
  it('D-09: modest half, display only none (and nothing drawn)', () => {
    assert.deepEqual(tailwindDraw(80, 'MODEST', cfg), { use: 50, pct: 5 });
    assert.deepEqual(tailwindDraw(80, 'DISPLAY_ONLY', cfg), { use: 0, pct: 0 });
    assert.equal(tailwindPct(50, 'DISPLAY_ONLY', cfg), 0);
    assert.equal(tailwindPct(200, 'STANDARD', cfg), 10, 'never past the largest');
  });
});

describe('the tailwind numbers of T23-04 (content/learning.json)', () => {
  const learningJson = JSON.parse(readFileSync(new URL('../../../content/learning.json', import.meta.url), 'utf8')) as { tailwind: TailwindConfig; topics: { perTopic: number; cap: number } };
  const real = learningJson.tailwind as TailwindConfig;
  it('150 answers a week, up to +60%, a stock of 300; still 0.4% an answer', () => {
    assert.deepEqual({ perWeek: real.perWeek, maxPct: real.maxPct, cap: real.cap }, { perWeek: 150, maxPct: 60, cap: 300 });
    assert.equal(real.maxPct / real.perWeek, 0.4);
    assert.deepEqual(tailwindDraw(300, 'STANDARD', real), { use: 150, pct: 60 });
    assert.deepEqual(tailwindDraw(50, 'STANDARD', real), { use: 50, pct: 20 });
    let s = 0;
    for (let i = 0; i < 400; i++) s = tailwindCredit(s, true, real);
    assert.equal(s, 300);
  });
  it('topics: 6 answers each (T23-09, from 8), up to 12 (T23-04)', () => {
    assert.deepEqual({ perTopic: learningJson.topics.perTopic, cap: learningJson.topics.cap }, { perTopic: 6, cap: 12 });
  });
});
