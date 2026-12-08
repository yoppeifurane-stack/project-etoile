/** T20-04: the main character's big play (the cut-in), the MVP's line and the night after the game. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { MatchdayLines } from '@etoile/content';
import { isBigPlay } from '../src/match/highlights.ts';
import { afterGameLine, afterGameLocation, mvpLine } from '../src/stage/matchdayLines.ts';

const P = ['LEADER', 'FIERY', 'COOL', 'EASYGOING', 'HARDWORKER', 'GENIUS', 'MOODMAKER', 'SENSITIVE'];
const by = (tag: string) => Object.fromEntries(P.map((p) => [p, [`${tag}-${p} 1 {opponent}`, `${tag}-${p} 2`, `${tag}-${p} 3`]]));
const m = { mvp: by('mvp'), after: { WIN: by('win'), LOSS: by('loss'), TIE: by('tie') } } as unknown as MatchdayLines;

describe('the big play (T20-04)', () => {
  const h = { bigYards: 30 };
  it('a touchdown, a sack, an interception, a long run or pass', () => {
    assert.equal(isBigPlay({ kind: 'PASS', result: 'COMPLETE', yards: 8, scoreType: 'TOUCHDOWN' }, h), true);
    assert.equal(isBigPlay({ kind: 'PASS', result: 'SACK', yards: -6 }, h), true);
    assert.equal(isBigPlay({ kind: 'PASS', result: 'INTERCEPTION', yards: 0 }, h), true);
    assert.equal(isBigPlay({ kind: 'RUN', result: 'RUN', yards: 30 }, h), true);
    assert.equal(isBigPlay({ kind: 'RUN', result: 'RUN', yards: 29 }, h), false);
    // A long kick return is not a down's play.
    assert.equal(isBigPlay({ kind: 'KICKOFF', result: 'KICK_RETURN', yards: 60 }, h), false);
  });
});

describe('the MVP and the night after (T20-04)', () => {
  it('the MVP: her personality, the same line for the same game', () => {
    const a = mvpLine(m, 'naomi', 'COOL', 7);
    assert.match(a!, /^mvp-COOL /);
    assert.equal(mvpLine(m, 'naomi', 'COOL', 7), a);
    assert.match(mvpLine(m, 'naomi', 'UNKNOWN', 7)!, /^mvp-LEADER /);
  });
  it('a win celebrates (the locker room or the city), a loss is quiet, a tie the locker room', () => {
    const wins = new Set(['2027-09-01', '2027-09-08', '2027-09-15', '2027-09-22', '2027-09-29', '2027-10-06'].map((d) => afterGameLocation('WIN', false, d)));
    assert.deepEqual([...wins].sort(), ['city', 'locker']);
    assert.equal(afterGameLocation('LOSS', true, '2027-09-01'), 'hotel');
    assert.equal(afterGameLocation('LOSS', false, '2027-09-01'), 'office');
    assert.equal(afterGameLocation('TIE', false, '2027-09-01'), 'locker');
  });
  it('her line by the result, the opponent filled', () => {
    for (const d of ['2027-09-01', '2027-09-08', '2027-09-15']) {
      const l = afterGameLine(m, 'naomi', 'FIERY', 'LOSS', 'Comets', d)!;
      assert.match(l, /^loss-FIERY /);
      assert.doesNotMatch(l, /\{opponent\}/);
    }
    assert.match(afterGameLine(m, 'naomi', 'FIERY', 'WIN', 'Comets', '2027-09-01')!, /^win-FIERY/);
  });
});
