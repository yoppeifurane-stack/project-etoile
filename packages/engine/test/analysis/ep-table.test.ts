/**
 * Measuring the expected points table (docs/03 §11.6, T1-25).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EpTableSchema } from '@etoile/content';
import {
  addMatchEp,
  buildEpTable,
  emptyEpCounts,
  EP_LAYOUT,
  type MatchResult,
  type PlayRecord,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const { balance } = content();

/** A play with only what the measurement reads. */
const play = (over: Record<string, unknown>, result: Record<string, unknown> = {}) =>
  ({
    period: 1,
    offense: 'HOME',
    ballOn: 25,
    down: 1,
    distance: 10,
    kind: 'RUN',
    ...over,
    result: { type: 'RUN', yards: 0, ...result },
  }) as unknown as PlayRecord;
// The fake match carries only plays: the measurement reads nothing else.
const match = (plays: PlayRecord[]) => ({ plays }) as unknown as MatchResult;

const cell = (
  c: ReturnType<typeof emptyEpCounts>,
  down: number,
  ballOn: number,
  distance: number,
) => {
  const row = Math.floor(ballOn / EP_LAYOUT.ballOnStep);
  const col = EP_LAYOUT.distanceBuckets.findIndex((b) => distance <= b);
  return { sum: c.sum[down - 1]![row]![col]!, n: c.n[down - 1]![row]![col]! };
};

describe('next score (docs/03 §11.6)', () => {
  const plays = [
    play({ ballOn: 25 }),
    play(
      { ballOn: 82, down: 2, distance: 8, kind: 'PASS' },
      { points: 6, scoringTeam: 'HOME', score: 'TOUCHDOWN' },
    ),
    play({ kind: 'PAT_KICK', down: 0 }, { points: 1, scoringTeam: 'HOME', type: 'PAT_GOOD' }),
    play({ kind: 'KICKOFF', down: 0 }),
    play({ offense: 'AWAY', ballOn: 33, period: 2 }),
    play({ ballOn: 52, period: 3 }),
    play(
      { offense: 'AWAY', ballOn: 71, period: 3, down: 4, distance: 6, kind: 'FIELD_GOAL' },
      { points: 3, scoringTeam: 'AWAY', type: 'FG_GOOD' },
    ),
  ];
  const c = emptyEpCounts();
  addMatchEp(c, match(plays));

  it('a touchdown counts with its try; the scoring snap itself too', () => {
    assert.deepEqual(cell(c, 1, 25, 10), { sum: 7, n: 1 });
    assert.deepEqual(cell(c, 2, 82, 8), { sum: 7, n: 1 });
  });

  it('nothing when the half ends without a score; the opponent scoring counts against', () => {
    assert.equal(cell(c, 1, 33, 10).sum, 0);
    assert.equal(cell(c, 1, 52, 10).sum, -3);
    assert.deepEqual(cell(c, 4, 71, 6), { sum: 3, n: 1 });
  });

  it('kickoffs for the receiving team, tries by their points', () => {
    assert.deepEqual([c.kickoffSum, c.kickoffN], [0, 1]);
    assert.deepEqual([c.patSum, c.patN], [1, 1]);
  });
});

describe('the table', () => {
  it('without samples it is the approximation; with them it moves toward the mean', () => {
    const empty = buildEpTable(emptyEpCounts(), balance, {
      engineVersion: 't',
      seed: '0',
      prior: 30,
    });
    assert.ok(EpTableSchema.safeParse(empty).success);
    assert.equal(empty.matches, 0);
    const c = emptyEpCounts();
    for (let i = 0; i < 300; i++)
      addMatchEp(
        c,
        match([play({ ballOn: 27 }, { points: 6, scoringTeam: 'HOME', score: 'TOUCHDOWN' })]),
      );
    const t = buildEpTable(c, balance, { engineVersion: 't', seed: '0', prior: 30 });
    const v = t.ep[0]![5]![EP_LAYOUT.distanceBuckets.indexOf(10)]!;
    const a = empty.ep[0]![5]![EP_LAYOUT.distanceBuckets.indexOf(10)]!;
    assert.ok(Math.abs(v - (300 * 6 + 30 * a) / 330) < 0.001, `${v}`);
  });

  it('conversion by yards to go; the last bucket takes everything longer', () => {
    const c = emptyEpCounts();
    addMatchEp(
      c,
      match([play({ down: 3, distance: 1 }, { firstDown: true }), play({ down: 4, distance: 25 })]),
    );
    assert.deepEqual([c.convAtt[0], c.convMade[0]], [1, 1]);
    assert.equal(c.convAtt[EP_LAYOUT.conversionMax - 1], 1);
  });
});
