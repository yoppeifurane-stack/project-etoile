import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { expectedWinPct, HOME_EDGE_PCT } from '../../src/league/preview.ts';

describe('expected win % (docs/06 §4.1)', () => {
  it('follows the middle of the target curve and is symmetric', () => {
    assert.equal(expectedWinPct(0, 'NEUTRAL'), 50);
    assert.equal(expectedWinPct(3, 'NEUTRAL'), 59); // 58.5 rounded
    assert.equal(expectedWinPct(-6, 'NEUTRAL'), 34);
    assert.equal(expectedWinPct(10, 'NEUTRAL') + expectedWinPct(-10, 'NEUTRAL'), 100);
    assert.equal(expectedWinPct(40, 'NEUTRAL'), 85);
  });
  it('adds the home edge and stays within 1–99', () => {
    assert.equal(expectedWinPct(0, 'HOME'), 50 + HOME_EDGE_PCT);
    assert.equal(expectedWinPct(0, 'AWAY'), 50 - HOME_EDGE_PCT);
    assert.ok(expectedWinPct(99, 'HOME') <= 99);
  });
});
