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
  it('suggests the cheapest affordable use of the kinds earned most, at most two', () => {
    const actions = { A: { type: 'IT', cost: 30 }, B: { type: 'IT', cost: 10 }, C: { type: 'TD', cost: 40 }, D: { type: 'MP', cost: 5 } };
    expect(suggestUses({ IT: 50, TD: 50, MP: 50 }, { IT: 3, TD: 9, MP: 1 }, actions)).toEqual([
      { action: 'C', type: 'TD', cost: 40 },
      { action: 'B', type: 'IT', cost: 10 },
    ]);
    // nothing earned of a kind, or nothing affordable: not suggested
    expect(suggestUses({ IT: 5, TD: 0, MP: 0 }, { IT: 3, TD: 0, MP: 0 }, actions)).toEqual([]);
  });
  it('uses the real costs of content/learning.json', () => {
    expect(suggestUses({ IT: 30, TD: 0, MP: 0 }, { IT: 1, TD: 0, MP: 0 })).toEqual([{ action: 'SPECIAL_TRAINING', type: 'IT', cost: 30 }]);
  });
});
