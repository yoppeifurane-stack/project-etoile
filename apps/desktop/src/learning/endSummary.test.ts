/** T9-05: the end of a session in numbers, and the uses to suggest. */
import { describe, expect, it } from 'vitest';
import { summarize, suggestUses } from './endSummary.ts';

describe('end summary (T9-05)', () => {
  it('right answers, time and the words once each', () => {
    const s = summarize(
      [
        { itemId: 'a', right: true },
        { itemId: 'b', right: false },
        { itemId: 'a', right: true },
      ],
      125_400,
    );
    expect(s).toEqual({ answered: 3, right: 2, accuracy: 67, words: ['a', 'b'], minutes: 2, seconds: 5 });
    expect(summarize([], 0).accuracy).toBe(0);
  });
  it('after points were earned, the cheapest uses the wallet can pay for, at most two (one kind, T12-19)', () => {
    const actions = { A: { cost: 30 }, B: { cost: 10 }, C: { cost: 40 }, D: { cost: 5 } };
    expect(suggestUses({ PT: 35 }, 4, actions)).toEqual([
      { action: 'D', cost: 5 },
      { action: 'B', cost: 10 },
    ]);
    // nothing earned, or nothing affordable: not suggested
    expect(suggestUses({ PT: 50 }, 0, actions)).toEqual([]);
    expect(suggestUses({ PT: 4 }, 3, actions)).toEqual([]);
  });
  it('uses the real costs of content/learning.json', () => {
    expect(suggestUses({ PT: 30 }, 1)).toEqual([{ action: 'SPECIAL_TRAINING', cost: 30 }]);
  });
});
