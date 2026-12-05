/** T8-03: how many match workers a desktop and a phone use. */
import { describe, expect, it } from 'vitest';
import { matchWorkers } from './poolSize.ts';

describe('the pool size by device (T8-03)', () => {
  it('a desktop uses its cores but one up to 8; a phone two or three', () => {
    expect([2, 4, 8, 12, 16].map((c) => matchWorkers(c, false))).toEqual([1, 3, 7, 8, 8]);
    expect([1, 2, 4, 5, 6, 8].map((c) => matchWorkers(c, true))).toEqual([2, 2, 2, 3, 3, 3]);
    expect(matchWorkers(Number.NaN, false)).toBe(0);
  });
});
