/**
 * The 32-team standings and playoffs (ADR-004, docs/02 §5.3–5.4): NFL tiebreakers and the
 * 7-seed bracket.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  nextRound,
  nflStandings,
  wildCardRound,
  type GameResult,
  type LeagueTeamRef,
} from '../../src/index.ts';

/** Two conferences A, B of divisions A1…A4, B1…B4, teams A1a…A1d etc. */
const teams: LeagueTeamRef[] = ['A', 'B'].flatMap((c) =>
  [1, 2, 3, 4].flatMap((d) =>
    ['a', 'b', 'c', 'd'].map((x) => ({ id: `${c}${d}${x}`, division: `${c}${d}`, conference: c })),
  ),
);
let week = 0;
/** A game the first team wins by `by` (0: a tie), at the first team's home. */
const g = (win: string, lose: string, by = 7): GameResult => ({
  week: ++week,
  home: win,
  away: lose,
  homeScore: 20 + by,
  awayScore: 20,
});
const place = (s: ReturnType<typeof nflStandings>, t: string) =>
  s.rows.find((r) => r.team === t)!.divisionPlace;

describe('division tiebreakers (docs/02 §5.3)', () => {
  it('two clubs: head-to-head first', () => {
    const s = nflStandings(
      teams,
      [g('A1b', 'A1a'), g('A1a', 'A2a'), g('A1b', 'A3a', 1), g('A2b', 'A1b')],
      1n,
    );
    // A1b 2-1 ahead of A1a 1-1 on record.
    assert.equal(place(s, 'A1b'), 1);
    const t = nflStandings(teams, [g('A1b', 'A1a'), g('A1a', 'A2a'), g('A2b', 'A1b')], 1n);
    // Both 1-1: A1b beat A1a.
    assert.ok(place(t, 'A1b') < place(t, 'A1a'));
  });

  it('two clubs split head-to-head: division record decides', () => {
    const s = nflStandings(
      teams,
      [
        g('A1a', 'A1b'),
        g('A1b', 'A1a'),
        g('A1b', 'A1c'),
        g('A2a', 'A1b'),
        g('A1a', 'A3a'),
        g('A1d', 'A1a'),
      ],
      1n,
    );
    // A1a 2-2 (div 1-2), A1b 2-2 (div 2-1).
    assert.ok(place(s, 'A1b') < place(s, 'A1a'));
  });

  it('three clubs: once one is ahead the other two start again from head-to-head', () => {
    // A1a, A1b, A1c all 2-2. Among them: a beat b, b beat c, c beat a (1-1 each) → division
    // record: a 2-1, b 1-2? Set up so a leads on division record, then b vs c by head-to-head.
    const r = [
      g('A1a', 'A1b'),
      g('A1b', 'A1c'),
      g('A1c', 'A1a'),
      g('A1a', 'A1d'),
      g('A2a', 'A1a'),
      g('A1b', 'A2b'),
      g('A2c', 'A1b'),
      g('A1c', 'A2d'),
      g('A2a', 'A1c'),
    ];
    const s = nflStandings(teams, r, 1n);
    // a: 2-2 (div 2-1); b: 2-2 (div 1-1); c: 2-2 (div 1-1): a first, then b beat c.
    assert.equal(place(s, 'A1a'), 1);
    assert.ok(place(s, 'A1b') < place(s, 'A1c'));
  });

  it('the same results and seed give the same table; only the draw depends on the seed', () => {
    const r = [g('A1a', 'A2a'), g('A1b', 'A2b')];
    assert.deepEqual(nflStandings(teams, r, 5n), nflStandings(teams, r, 5n));
  });
});

describe('seeds (docs/02 §5.4)', () => {
  it('7 per conference: 4 division winners first, then 3 wild cards; a 2nd place can out-seed nobody above the winners', () => {
    // A1a wins 5, A1b wins 4 (second in A1), other A divisions' winners win 1 each.
    const r: GameResult[] = [];
    for (let i = 0; i < 5; i++) r.push(g('A1a', `B${(i % 4) + 1}d`));
    for (let i = 0; i < 4; i++) r.push(g('A1b', `B${(i % 4) + 1}c`));
    r.push(g('A2a', 'B1b'), g('A3a', 'B2b'), g('A4a', 'B3b'));
    const s = nflStandings(teams, r, 3n);
    const a = s.seeds.get('A')!;
    assert.equal(a.length, 7);
    assert.equal(a[0], 'A1a');
    assert.deepEqual(new Set(a.slice(0, 4)), new Set(['A1a', 'A2a', 'A3a', 'A4a']));
    assert.equal(a[4], 'A1b');
    assert.equal(s.seeds.get('B')!.length, 7);
  });

  it('wild card: only the best of a division is compared with the other divisions', () => {
    // Winners 2-0. A2b, A2c (same division) and A3b all 1-1; A2b beat A2c, so A2b goes first.
    const r = [
      g('A1a', 'B1a'), g('A1a', 'B1b'), g('A2a', 'B1c'), g('A2a', 'B1d'),
      g('A3a', 'B2a'), g('A3a', 'B2b'), g('A4a', 'B2c'), g('A4a', 'B2d'),
      g('A2b', 'A2c'), g('B4a', 'A2b'), g('A2c', 'B3a'), g('A3b', 'B3b'), g('B4b', 'A3b'),
    ]; // prettier-ignore
    const s = nflStandings(teams, r, 9n);
    const a = s.seeds.get('A')!;
    assert.deepEqual(new Set(a.slice(4)), new Set(['A2b', 'A2c', 'A3b']));
    assert.equal(a[4], 'A2b');
  });
});

describe('bracket (docs/02 §5.4)', () => {
  const seeds = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7'];
  it('wild card: 2–7, 3–6, 4–5 at the higher seed; seed 1 rests', () => {
    assert.deepEqual(wildCardRound(seeds), [
      { home: 'S2', away: 'S7' },
      { home: 'S3', away: 'S6' },
      { home: 'S4', away: 'S5' },
    ]);
  });
  it('divisional re-seeds: seed 1 meets the lowest seed left', () => {
    assert.deepEqual(nextRound(seeds, ['S1', 'S2', 'S6', 'S5']), [
      { home: 'S1', away: 'S6' },
      { home: 'S2', away: 'S5' },
    ]);
    assert.deepEqual(nextRound(seeds, ['S6', 'S2']), [{ home: 'S2', away: 'S6' }]);
  });
});
