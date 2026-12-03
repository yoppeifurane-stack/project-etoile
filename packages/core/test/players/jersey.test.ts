import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { jerseyNumbers } from '../../src/players/jersey.ts';

describe('jersey numbers (docs/06 §4.3)', () => {
  it('usual ranges, no repeats, then the next range', () => {
    const n = jerseyNumbers([
      { id: 'a', position: 'QB' },
      { id: 'b', position: 'QB' },
      { id: 'c', position: 'WR' },
      { id: 'd', position: 'DE' },
      { id: 'e', position: 'OT' },
    ]);
    assert.deepEqual([...n.values()], [1, 2, 10, 90, 60]);
    const many = jerseyNumbers(
      Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, position: 'TE' as const })),
    );
    assert.equal(new Set(many.values()).size, 30);
    assert.equal(many.get('t10'), 40);
  });
});
