/**
 * Down-and-distance buckets (docs/03 §11.1), used by play-action now and the coach AI later.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { downDistance } from '../../src/index.ts';

describe('downDistance (docs/03 §11.1)', () => {
  it('splits every down by yards to go', () => {
    const cases: [number, number, string][] = [
      [1, 10, '1_10'],
      [1, 5, '1_10'], // 1st and goal from the 5, or after a penalty
      [1, 15, '1_LONG'],
      [2, 1, '2_SHORT'],
      [2, 3, '2_SHORT'],
      [2, 4, '2_MED'],
      [2, 6, '2_MED'],
      [2, 7, '2_LONG'],
      [3, 2, '3_SHORT'],
      [3, 3, '3_MED'],
      [3, 6, '3_MED'],
      [3, 7, '3_LONG'],
      [3, 12, '3_LONG'],
      [3, 13, '3_XLONG'],
      [4, 1, '4_X'],
      [4, 20, '4_X'],
    ];
    for (const [down, distance, want] of cases)
      assert.equal(downDistance(down, distance), want, `${down} & ${distance}`);
  });
});
