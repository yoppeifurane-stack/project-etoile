/** T19-02: the five chapters — their conditions, each once, the rival's choice, determinism. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chapterNumber, chooseRival, newChapters, reachedChapters, type ChapterFacts } from '../../src/league/chapters.ts';

const f = (o: Partial<ChapterFacts>): ChapterFacts => ({ started: true, wins: 0, rivalWins: 0, playoffs: false, bowl: false, ...o });

describe('the chapters (T19-02)', () => {
  it('the new game opens the first; a win the second; a win over the rival the third', () => {
    assert.deepEqual(reachedChapters(f({})), ['OPENING']);
    assert.deepEqual(reachedChapters(f({ wins: 1 })), ['OPENING', 'FIRST_WIN']);
    assert.deepEqual(reachedChapters(f({ wins: 3, rivalWins: 1 })), ['OPENING', 'FIRST_WIN', 'RIVAL']);
  });
  it('the playoffs and the Bowl in their order, a berth before a win over the rival too', () => {
    assert.deepEqual(reachedChapters(f({ wins: 9, playoffs: true })), ['OPENING', 'FIRST_WIN', 'PLAYOFF']);
    assert.deepEqual(reachedChapters(f({ wins: 14, rivalWins: 2, playoffs: true, bowl: true })), ['OPENING', 'FIRST_WIN', 'RIVAL', 'PLAYOFF', 'BOWL']);
    assert.deepEqual([1, 2, 3, 4, 5], ['OPENING', 'FIRST_WIN', 'RIVAL', 'PLAYOFF', 'BOWL'].map((c) => chapterNumber(c as never)));
  });
  it('each chapter once: the kept ones never come again', () => {
    assert.deepEqual(newChapters(f({ wins: 2 }), ['OPENING']), ['FIRST_WIN']);
    assert.deepEqual(newChapters(f({ wins: 2 }), ['OPENING', 'FIRST_WIN']), []);
  });
  it("the rival: the division's other club with the most wins in history, ties to the lower abbreviation", () => {
    const clubs = [
      { abbr: 'PAR', division: 'N', historyWins: 0 },
      { abbr: 'LYO', division: 'N', historyWins: 120 },
      { abbr: 'BOR', division: 'N', historyWins: 120 },
      { abbr: 'NYR', division: 'N', historyWins: 90 },
      { abbr: 'DEN', division: 'S', historyWins: 200 },
    ];
    assert.equal(chooseRival({ abbr: 'PAR', division: 'N' }, clubs), 'BOR');
    assert.equal(chooseRival({ abbr: 'PAR', division: 'N' }, [...clubs].reverse()), 'BOR');
    assert.equal(chooseRival({ abbr: 'PAR', division: 'X' }, clubs), undefined);
  });
});
