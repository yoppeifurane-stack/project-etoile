/** T22-05: the first study recommends the 3-minute course, whatever today's cards left. */
import { describe, expect, it } from 'vitest';
import { firstCourses } from './Vocabulary.tsx';

describe('the first study (T22-05)', () => {
  it('the shortest course is the recommended one; the numbers stay', () => {
    const c = firstCourses([
      { id: 'short', minutes: 3, cards: 10, points: 20, topics: 1, recommended: false },
      { id: 'long', minutes: 10, cards: 30, points: 60, topics: 3, recommended: true },
    ]);
    expect(c.map((x) => [x.id, x.recommended, x.points])).toEqual([
      ['short', true, 20],
      ['long', false, 60],
    ]);
  });
});
