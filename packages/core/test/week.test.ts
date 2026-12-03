/** The year's turns and the awards (docs/02 §5.1, §5.5; T4-01). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TURN_CODES,
  nextTurn,
  playerValue,
  playoffFixtures,
  playoffRoundOf,
  seasonAwards,
  turnPhase,
  weekOf,
  weeklyAwards,
  type PlayerLine,
  type TeamLine,
} from '../src/index.ts';

describe('calendar (docs/02 §5.1)', () => {
  it('has 31 turns: O1–O8, P1, W1–W18, PO1–PO4', () => {
    assert.equal(TURN_CODES.length, 31);
    assert.deepEqual(TURN_CODES.slice(7, 11), ['O8', 'P1', 'W1', 'W2']);
    assert.equal(TURN_CODES.at(-1), 'PO4');
  });
  it('phases, weeks and rounds', () => {
    assert.equal(turnPhase('O3'), 'OFFSEASON');
    assert.equal(turnPhase('P1'), 'PRESEASON');
    assert.equal(turnPhase('W18'), 'REGULAR');
    assert.equal(turnPhase('PO2'), 'PLAYOFF');
    assert.equal(weekOf('W7'), 7);
    assert.equal(weekOf('PO1'), undefined);
    assert.equal(playoffRoundOf('PO3'), 3);
    assert.throws(() => turnPhase('X9'));
  });
  it('wraps to O1 of the next year after the bowl', () => {
    assert.deepEqual(nextTurn('O8'), { code: 'P1', newYear: false });
    assert.deepEqual(nextTurn('W18'), { code: 'PO1', newYear: false });
    assert.deepEqual(nextTurn('PO4'), { code: 'O1', newYear: true });
  });
});

const line = (
  id: string,
  team: string,
  position: string,
  stats: PlayerLine['stats'],
  extra: Partial<PlayerLine> = {},
): PlayerLine => ({
  id,
  team,
  position,
  stats: { games: 17, ...stats },
  ovr: 70,
  ...extra,
});
const teams: TeamLine[] = [
  { team: 'A', wins: 13, losses: 4, ties: 0, expectedPct: 55 },
  { team: 'B', wins: 4, losses: 13, ties: 0, expectedPct: 50 },
  { team: 'C', wins: 10, losses: 7, ties: 0, expectedPct: 30 },
];

describe('awards (docs/02 §5.5)', () => {
  const players = [
    line('A-QB', 'A', 'QB', { pass_yds: 4200, pass_td: 32, pass_int: 9 }),
    line('B-QB', 'B', 'QB', { pass_yds: 4300, pass_td: 33, pass_int: 9 }),
    line(
      'C-RB',
      'C',
      'RB',
      { rush_yds: 1500, rush_td: 14, rec: 30, rec_yds: 250 },
      { rookie: true },
    ),
    line('A-DE', 'A', 'DE', { tackles: 50, sacks: 15, tfl: 12, ff: 3 }),
    line('B-CB', 'B', 'CB', { tackles: 60, ints: 7, pd: 15 }, { prevGames: 4 }),
    line('A-K', 'A', 'K', { fg_att: 30, fg_made: 27, xp_made: 40 }),
    line('A-OT', 'A', 'OT', {}, { ovr: 85 }),
    line('B-OT', 'B', 'OT', { games: 8 }, { ovr: 90 }),
  ];
  const awards = seasonAwards({ players, teams });
  const winner = (t: string) => awards.find((a) => a.type === t && a.rank === 1)?.player;

  it('weights the MVP by the record; OPOY ignores it', () => {
    assert.equal(winner('MVP'), 'A-QB');
    assert.equal(winner('OPOY'), 'B-QB');
    assert.equal(winner('DPOY'), 'A-DE');
    assert.equal(winner('ROY'), 'C-RB');
    assert.equal(winner('COMEBACK'), 'B-CB');
    assert.equal(awards.find((a) => a.type === 'COACH')?.team, 'C');
  });
  it('fills the All-League slots; linemen by OVR and games', () => {
    const ol = awards.filter((a) => a.slot === 'OL');
    assert.deepEqual(
      ol.map((a) => [a.type, a.player]),
      [
        ['ALL_LEAGUE_1', 'A-OT'],
        ['ALL_LEAGUE_1', 'B-OT'],
      ],
    );
    assert.equal(awards.filter((a) => a.slot === 'QB').length, 2);
    assert.equal(playerValue(players[6]!) > playerValue(players[7]!), true);
  });
  it('lists the leaders in order and does not depend on the input order', () => {
    const lead = awards.filter((a) => a.type === 'LEADER_PASS_YDS').map((a) => a.player);
    assert.deepEqual(lead, ['B-QB', 'A-QB']);
    assert.deepEqual(seasonAwards({ players: [...players].reverse(), teams }), awards);
  });
  it('gives the Étoile Bowl MVP to the champion only', () => {
    const final = { champion: 'B', players: [players[0]!, players[1]!, players[4]!] };
    const a = seasonAwards({ players, teams, final }).find((x) => x.type === 'BOWL_MVP');
    assert.equal(a?.player, 'B-QB');
  });
  it('players of the week', () => {
    const w = weeklyAwards(3, [
      line('X', 'A', 'WR', { rec: 9, rec_yds: 180, rec_td: 2 }),
      line('Y', 'B', 'S', { tackles: 8, ints: 2 }),
    ]);
    assert.deepEqual(
      w.map((a) => [a.type, a.player, a.week]),
      [
        ['POW_OFF', 'X', 3],
        ['POW_DEF', 'Y', 3],
      ],
    );
  });
});

describe('playoff fixtures (docs/02 §5.4)', () => {
  // Two conferences of seven seeds each; the table only needs seeds, seed numbers and pct.
  const conf = (k: string) => Array.from({ length: 7 }, (_, i) => `${k}${i + 1}`);
  const rows = ['A', 'B'].flatMap((k) =>
    conf(k).map((team, i) => ({
      team,
      division: `${k}d`,
      conference: k,
      wins: 13 - i,
      losses: 4 + i,
      ties: 0,
      pct: (13 - i) / 17,
      pointsFor: 0,
      pointsAgainst: 0,
      divisionPlace: 1,
      seed: i + 1,
    })),
  );
  const table = {
    rows,
    seeds: new Map([
      ['A', conf('A')],
      ['B', conf('B')],
    ]),
  };
  const win = (home: string, away: string, homeWins = true) => ({
    home,
    away,
    homeScore: homeWins ? 21 : 10,
    awayScore: homeWins ? 10 : 21,
  });

  it('wild card: 2–7, 3–6, 4–5 per conference', () => {
    const r1 = playoffFixtures(table, 1, []);
    assert.deepEqual(
      r1.slice(0, 3).map((g) => `${g.home}-${g.away}`),
      ['A2-A7', 'A3-A6', 'A4-A5'],
    );
    assert.equal(r1.length, 6);
  });
  it('re-seeds: seed 1 meets the lowest seed left; the bowl is neutral', () => {
    const wc = [
      win('A2', 'A7'), win('A3', 'A6', false), win('A4', 'A5'),
      win('B2', 'B7'), win('B3', 'B6'), win('B4', 'B5'),
    ]; // prettier-ignore
    const r2 = playoffFixtures(table, 2, wc);
    assert.deepEqual(
      r2.slice(0, 2).map((g) => `${g.home}-${g.away}`),
      ['A1-A6', 'A2-A4'],
    );
    const div = [win('A1', 'A6'), win('A2', 'A4'), win('B1', 'B4'), win('B2', 'B3', false)];
    const r3 = playoffFixtures(table, 3, [...wc, ...div]);
    assert.deepEqual(
      r3.map((g) => `${g.home}-${g.away}`),
      ['A1-A2', 'B1-B3'],
    );
    const conf3 = [win('A1', 'A2', false), win('B1', 'B3', false)];
    const r4 = playoffFixtures(table, 4, [...wc, ...div, ...conf3]);
    assert.deepEqual(r4, [{ home: 'A2', away: 'B3', neutral: true }]);
  });
});
