/**
 * Standings and tiebreakers (docs/02 §5.3), playoff seeds (§5.4).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { playoffSeeds, standings, type GameResult } from '../../src/index.ts';

const teams = [
  { id: 'AAA', division: 'EAST' },
  { id: 'BBB', division: 'EAST' },
  { id: 'CCC', division: 'WEST' },
  { id: 'DDD', division: 'WEST' },
];
const g = (home: string, away: string, hs: number, as: number): GameResult => ({
  week: 1,
  home,
  away,
  homeScore: hs,
  awayScore: as,
});
const order = (results: GameResult[], seed = 1n) =>
  standings(teams, results, seed).map((r) => r.team);

describe('standings (docs/02 §5.3)', () => {
  it('counts wins, losses, ties (half a win), points and division games', () => {
    const t = standings(teams, [g('AAA', 'BBB', 20, 10), g('CCC', 'AAA', 7, 7)], 1n);
    const a = t.find((r) => r.team === 'AAA')!;
    assert.deepEqual([a.wins, a.losses, a.ties, a.pointsFor, a.pointsAgainst], [1, 0, 1, 27, 17]);
    assert.equal(a.pct, 0.75);
    assert.deepEqual([a.divWins, a.divLosses, a.divTies], [1, 0, 0]);
  });

  it('best record first', () => {
    assert.deepEqual(
      order([
        g('AAA', 'BBB', 1, 0),
        g('AAA', 'CCC', 1, 0),
        g('DDD', 'BBB', 1, 0),
        g('CCC', 'BBB', 3, 0),
      ]).slice(0, 1),
      ['AAA'],
    );
  });

  it('a tie on record goes to the head-to-head winner', () => {
    // CCC and DDD both 1-1; DDD beat CCC.
    const r = [g('CCC', 'AAA', 10, 0), g('DDD', 'CCC', 10, 0), g('BBB', 'DDD', 10, 0)];
    const o = order(r);
    assert.ok(o.indexOf('DDD') < o.indexOf('CCC'));
  });

  it('then the division record, then point difference, then points', () => {
    // AAA and CCC 1-1, never met; AAA won its division game.
    const div = [
      g('AAA', 'BBB', 3, 0),
      g('DDD', 'AAA', 3, 0),
      g('CCC', 'BBB', 3, 0),
      g('DDD', 'CCC', 3, 0),
    ];
    const o = order(div);
    assert.ok(o.indexOf('AAA') < o.indexOf('CCC'));
    // All four 1-1 and 1-1 among themselves; AAA and DDD won their division game; BBB and CCC
    // lost theirs, and BBB has the better point difference.
    const pd = [
      g('BBB', 'DDD', 30, 0),
      g('AAA', 'BBB', 10, 0),
      g('CCC', 'AAA', 3, 0),
      g('DDD', 'CCC', 10, 0),
    ];
    const p = standings(teams, pd, 1n);
    const bbb = p.findIndex((r) => r.team === 'BBB');
    const ccc = p.findIndex((r) => r.team === 'CCC');
    assert.ok(bbb < ccc, 'BBB +20 beats CCC −7');
  });

  it('a full tie is drawn by the seed, the same way every time', () => {
    const none: GameResult[] = [];
    assert.deepEqual(order(none, 5n), order(none, 5n));
    const draws = new Set([1n, 2n, 3n, 4n, 5n, 6n].map((s) => order(none, s).join()));
    assert.ok(draws.size > 1);
  });
});

describe('playoff seeds (docs/02 §5.4)', () => {
  it('division winners are seeds 1–2 by record, then the two best others', () => {
    const eight = [
      ...['A1', 'A2', 'A3', 'A4'].map((id) => ({ id, division: 'EAST' })),
      ...['B1', 'B2', 'B3', 'B4'].map((id) => ({ id, division: 'WEST' })),
    ];
    const r: GameResult[] = [];
    // East is strong: A1 > A2 > A3 > everyone in the West; B1 best of the West.
    const rank = ['A1', 'A2', 'A3', 'B1', 'A4', 'B2', 'B3', 'B4'];
    rank.forEach((x, i) => rank.slice(i + 1).forEach((y) => r.push(g(x, y, 10, 0))));
    const t = standings(eight, r, 1n);
    assert.deepEqual(playoffSeeds(t), ['A1', 'B1', 'A2', 'A3']);
  });
});
