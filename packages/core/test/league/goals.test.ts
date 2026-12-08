/** T19-01: the season's goal — the tiers, met and missed the next season, the rewards, determinism. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { goalForSeasonIndex, goalProgress, goalReward, nextGoalTier, weekGoal, type GoalsConfig, type SeasonGoal, type GoalRecord } from '../../src/league/goals.ts';

const cfg = JSON.parse(readFileSync(new URL('../../../../content/goals.json', import.meta.url), 'utf8')) as GoalsConfig;
const rec = (o: Partial<GoalRecord>): GoalRecord => ({ wins: 0, losses: 0, ties: 0, left: 17, regularOver: false, ...o });

describe('the tiers (T19-01)', () => {
  it('met: 3 wins → a winning record → the playoffs → the division, and it stays there', () => {
    let tier = cfg.first;
    const seen = [tier];
    for (let y = 0; y < 5; y++) {
      tier = nextGoalTier({ year: y, tier, result: 'MET', playoffs: false }, [], cfg);
      seen.push(tier);
    }
    assert.deepEqual(seen, ['WINS3', 'WINNING', 'PLAYOFF', 'DIVISION', 'DIVISION', 'DIVISION']);
  });
  it('missed: the same tier the next season (no penalty)', () => {
    assert.equal(nextGoalTier({ year: 1, tier: 'WINS3', result: 'MISSED' }, [], cfg), 'WINS3');
    assert.equal(nextGoalTier({ year: 3, tier: 'PLAYOFF', result: 'MISSED' }, [], cfg), 'PLAYOFF');
  });
  it('two playoffs in a row from the division make it the Bowl; the streak broken goes back', () => {
    const h: SeasonGoal[] = [{ year: 3, tier: 'PLAYOFF', result: 'MET', playoffs: true }];
    assert.equal(nextGoalTier({ year: 4, tier: 'DIVISION', result: 'MISSED', playoffs: true }, h, cfg), 'BOWL');
    assert.equal(nextGoalTier({ year: 5, tier: 'BOWL', result: 'MISSED', playoffs: true }, [...h, { year: 4, tier: 'DIVISION', playoffs: true }], cfg), 'BOWL');
    assert.equal(nextGoalTier({ year: 5, tier: 'BOWL', result: 'MISSED', playoffs: false }, [...h, { year: 4, tier: 'DIVISION', playoffs: true }], cfg), 'DIVISION');
    // Below the division's tier the streak does not count.
    assert.equal(nextGoalTier({ year: 2, tier: 'WINNING', result: 'MET', playoffs: true }, [{ year: 1, tier: 'WINS3', playoffs: true }], cfg), 'PLAYOFF');
  });
  it("a save from before: the tier by its seasons played", () => {
    assert.deepEqual([0, 1, 2, 3, 7].map((i) => goalForSeasonIndex(i, cfg)), ['WINS3', 'WINNING', 'PLAYOFF', 'DIVISION', 'DIVISION']);
  });
});

describe('the progress (T19-01)', () => {
  it('3 wins: 「2/3」, met on the third, out when the games left cannot make it', () => {
    assert.deepEqual(goalProgress('WINS3', rec({ wins: 2, losses: 3, left: 12 }), cfg), { tier: 'WINS3', current: 2, target: 3, met: false, out: false });
    assert.equal(goalProgress('WINS3', rec({ wins: 3, left: 10 }), cfg).met, true);
    assert.equal(goalProgress('WINS3', rec({ wins: 1, losses: 15, left: 1 }), cfg).out, true);
  });
  it('a winning record: met early when the losses can no longer catch up, else at the end', () => {
    assert.equal(goalProgress('WINNING', rec({ wins: 9, losses: 0, left: 8 }), cfg).met, true);
    assert.equal(goalProgress('WINNING', rec({ wins: 8, losses: 0, left: 9 }), cfg).met, false);
    assert.equal(goalProgress('WINNING', rec({ wins: 9, losses: 8, left: 0, regularOver: true }), cfg).met, true);
    assert.equal(goalProgress('WINNING', rec({ wins: 8, losses: 8, ties: 1, left: 0, regularOver: true }), cfg).out, true);
    assert.equal(goalProgress('WINNING', rec({ wins: 3, losses: 4, left: 10 }), cfg).target, 9);
  });
  it('the playoffs, the division and the Bowl', () => {
    assert.equal(goalProgress('PLAYOFF', rec({ regularOver: true, playoffs: true, left: 0 }), cfg).met, true);
    assert.equal(goalProgress('PLAYOFF', rec({ regularOver: true, left: 0 }), cfg).out, true);
    assert.equal(goalProgress('DIVISION', rec({ regularOver: true, division: true, playoffs: true, left: 0 }), cfg).met, true);
    assert.equal(goalProgress('BOWL', rec({ regularOver: true, playoffs: true, left: 0 }), cfg).out, false);
    assert.equal(goalProgress('BOWL', rec({ regularOver: true, playoffs: true, bowl: true, left: 0 }), cfg).met, true);
  });
});

describe('the rewards and the week (T19-01)', () => {
  it("the tier's reward when met, nothing when missed", () => {
    assert.deepEqual(goalReward({ year: 1, tier: 'PLAYOFF', result: 'MET' }, cfg), cfg.rewards.PLAYOFF);
    assert.equal(goalReward({ year: 1, tier: 'PLAYOFF', result: 'MISSED' }, cfg), undefined);
    assert.equal(goalReward({ year: 1, tier: 'PLAYOFF' }, cfg), undefined);
  });
  it("the week's goal: the game not played and the focus", () => {
    assert.deepEqual(weekGoal({ opponent: 'LYO', home: true, played: false, days: 2 }, 'OL'), { game: { opponent: 'LYO', home: true, days: 2 }, focus: 'OL' });
    assert.deepEqual(weekGoal({ opponent: 'LYO', home: true, played: true, days: 0 }, undefined), {});
  });
  it('deterministic: the same seasons give the same goals', () => {
    const run = () => {
      let g: SeasonGoal = { year: 1, tier: cfg.first };
      const out: string[] = [];
      const hist: SeasonGoal[] = [];
      for (let y = 1; y <= 8; y++) {
        const met = (y * 7) % 3 !== 0;
        const done: SeasonGoal = { ...g, result: met ? 'MET' : 'MISSED', playoffs: y > 3 };
        const tier = nextGoalTier(done, hist, cfg);
        hist.push(done);
        g = { year: y + 1, tier };
        out.push(tier);
      }
      return out;
    };
    assert.deepEqual(run(), run());
  });
});
