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

  it("a main character's own number is kept; the others fill around it (T7-11)", () => {
    const n = jerseyNumbers(
      [
        { id: 'w1', position: 'WR' },
        { id: 'q', position: 'QB' },
        { id: 'w2', position: 'WR' },
      ],
      new Map([['q', 12], ['w2', 81]]),
    );
    assert.deepEqual([...n.entries()], [['w1', 10], ['q', 12], ['w2', 81]]);
    const e = jerseyNumbers([{ id: 'a', position: 'QB' }, { id: 'b', position: 'QB' }], new Map([['b', 1]]));
    assert.equal(e.get('a'), 2);
  });
});
