/**
 * The match skeleton with placeholder resolution (docs/03 §1.1–1.3, §5.1, §13.1, §13.3):
 * reproducibility, completion of 1,000 matches, invariants, commentary on its own stream.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BalanceSchema, CommentarySchema, RuleSetSchema, type Commentary } from '@etoile/content';
import {
  COMMENTARY_KEYS,
  createMatch,
  runsOf,
  simulateMatch,
  standardTeam,
  type GameState,
  type MatchSetup,
  type PlayRecord,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const read = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/${file}`, import.meta.url), 'utf8'));
const rules = RuleSetSchema.parse(read('rules.json'));
const balance = BalanceSchema.parse(read('balance.json'));
const commentary = CommentarySchema.parse(read('commentary.ja.json'));

const setup = (seed: bigint, over: Partial<MatchSetup> = {}): MatchSetup => ({
  seed,
  rules,
  balance,
  commentary,
  content: content().pack,
  home: standardTeam('HOME'),
  away: standardTeam('AWAY'),
  options: { playoff: false },
  ...over,
});

/** Everything about a play except its text. */
const facts = (plays: readonly PlayRecord[]) => plays.map(({ text: _t, ...rest }) => rest);

describe('play-action run setup from this match (docs/03 §6.10.1, T1-11)', () => {
  it('takes only the offense’s own run plays, without penalties', () => {
    const plays = simulateMatch(setup(5n)).plays;
    const home = runsOf(plays, 'HOME');
    const want = plays.filter(
      (p) => p.offense === 'HOME' && p.kind === 'RUN' && !p.result.type.startsWith('PENALTY'),
    );
    assert.ok(home.length > 10);
    assert.equal(home.length, want.length);
    assert.deepEqual(home[0], {
      down: want[0]!.down,
      distance: want[0]!.distance,
      yards: want[0]!.result.yards,
      firstDown: want[0]!.result.firstDown,
    });
  });

  it('play-action and screen plays are called and recorded in matches', () => {
    const plays = simulateMatch(setup(6n)).plays;
    assert.ok(plays.some((p) => p.result.pass?.paBites !== undefined));
    assert.ok(plays.some((p) => p.result.pass?.screen !== undefined));
  });
});

describe('penalties in matches (docs/03 §9, T1-15)', () => {
  it('fouls are recorded; accepted ones replace the play, declined ones leave it', () => {
    let accepted = 0;
    let declined = 0;
    for (let seed = 20n; seed < 30n; seed++) {
      for (const p of simulateMatch(setup(seed)).plays) {
        for (const f of p.result.penalties ?? []) {
          if (f.accepted) {
            accepted++;
            assert.ok(p.result.type.startsWith('PENALTY'), p.result.type);
          } else declined++;
        }
        if (p.result.type === 'PENALTY_OFFENSE' || p.result.type === 'PENALTY_DEFENSE')
          assert.ok(p.result.penalties?.some((f) => f.accepted));
      }
    }
    assert.ok(accepted > 50, `accepted ${accepted}`);
    assert.ok(declined > 0, `declined ${declined}`);
  });

  it('the settings can switch penalties off', () => {
    const r = simulateMatch(setup(21n, { options: { playoff: false, penaltyRate: 0 } }));
    assert.ok(r.plays.every((p) => !p.result.penalties));
  });
});

const N = 1000;

describe('reproducibility (§1.3)', () => {
  it('the same seed gives exactly the same match', () => {
    assert.deepEqual(simulateMatch(setup(42n)), simulateMatch(setup(42n)));
  });

  it('different seeds give different matches', () => {
    assert.notEqual(simulateMatch(setup(1n)).checksum, simulateMatch(setup(2n)).checksum);
  });

  it('stepping one play at a time gives the same match as simulateMatch', () => {
    const sim = createMatch(setup(7n));
    const plays: PlayRecord[] = [];
    for (let p = sim.step(); p; p = sim.step()) plays.push(p);
    assert.equal(sim.step(), null);
    assert.deepEqual(plays, simulateMatch(setup(7n)).plays);
    assert.deepEqual(sim.result(), simulateMatch(setup(7n)));
  });
});

describe('commentary runs on its own stream (§13.3)', () => {
  it('changing the wording or the number of variants does not change the match', () => {
    const other: Commentary = {
      ...commentary,
      templates: Object.fromEntries(
        Object.keys(commentary.templates).map((k) => [k, ['A', 'B', 'C', 'D']]),
      ),
    };
    for (const seed of [3n, 4n, 5n]) {
      const a = simulateMatch(setup(seed));
      const b = simulateMatch(setup(seed, { commentary: other }));
      assert.equal(a.checksum, b.checksum);
      assert.deepEqual(facts(a.plays), facts(b.plays));
    }
  });

  it('the dictionary has every template the engine uses, and every play has text', () => {
    for (const key of COMMENTARY_KEYS) assert.ok(commentary.templates[key], key);
    for (const p of simulateMatch(setup(11n)).plays) assert.ok(p.text.length > 0, `play ${p.no}`);
  });

  it('a missing template is reported', () => {
    const { RUN: _run, ...rest } = commentary.templates;
    assert.throws(
      () => simulateMatch(setup(1n, { commentary: { ...commentary, templates: rest } })),
      /RUN/,
    );
  });
});

function checkInvariants(prev: GameState, next: GameState, play: PlayRecord, label: string): void {
  assert.ok(next.period >= prev.period, `${label}: period went back`);
  if (next.period === prev.period) assert.ok(next.clock <= prev.clock, `${label}: clock went up`);
  assert.ok(next.clock >= 0, `${label}: negative clock`);
  for (const side of ['HOME', 'AWAY'] as const) {
    assert.ok(next.score[side] >= prev.score[side], `${label}: score went down`);
    assert.ok(next.timeouts[side] >= 0 && next.timeouts[side] <= 3, `${label}: timeouts`);
  }
  assert.ok([1, 2, 3, 4].includes(next.down), `${label}: down ${next.down}`);
  if (next.phase === 'SCRIMMAGE') {
    assert.ok(next.ballOn10 > 0 && next.ballOn10 < 1000, `${label}: ballOn ${next.ballOn10}`);
    assert.ok(
      next.distance10 > 0 && next.distance10 <= 1000 - next.ballOn10,
      `${label}: distance ${next.distance10}`,
    );
  }
  assert.ok(
    play.down >= 1 && play.down <= 4 && play.ballOn >= 0 && play.ballOn <= 100,
    `${label}: record`,
  );
}

describe(`${N} matches with the placeholder resolution`, () => {
  const totals = { points: 0, scrimmage: 0, overtime: 0, ties: 0 };

  it('all finish without errors and keep the invariants', () => {
    for (let i = 0; i < N; i++) {
      const sim = createMatch(setup(BigInt(1000 + i)));
      let prev = sim.state();
      let lastNo = 0;
      const points = { HOME: 0, AWAY: 0 };
      for (let play = sim.step(); play; play = sim.step()) {
        const label = `seed ${1000 + i} play ${play.no}`;
        const next = sim.state();
        assert.equal(play.no, lastNo + 1, `${label}: play numbers`);
        lastNo = play.no;
        checkInvariants(prev, next, play, label);
        if (play.result.points && play.result.scoringTeam)
          points[play.result.scoringTeam] += play.result.points;
        assert.ok(play.no < 400, `${label}: runaway match`);
        prev = next;
      }
      const end = sim.state();
      const result = sim.result();
      assert.equal(end.phase, 'END');
      assert.deepEqual(points, end.score, `seed ${1000 + i}: score = sum of scoring plays`);
      assert.deepEqual(result.finalScore, { home: end.score.HOME, away: end.score.AWAY });
      assert.equal(result.winner, end.result);
      totals.points += end.score.HOME + end.score.AWAY;
      totals.scrimmage += result.box.HOME.plays + result.box.AWAY.plays;
      if (result.overtime) totals.overtime++;
      if (result.winner === 'TIE') totals.ties++;
    }
  });

  it('produce plausible numbers (loose sanity, not calibration: that is T1-24)', () => {
    const perTeamPoints = totals.points / (2 * N);
    const perTeamPlays = totals.scrimmage / (2 * N);
    assert.ok(perTeamPoints > 10 && perTeamPoints < 40, `points per team ${perTeamPoints}`);
    assert.ok(perTeamPlays > 45 && perTeamPlays < 85, `plays per team ${perTeamPlays}`);
    assert.ok(totals.overtime > 0 && totals.overtime < N * 0.2, `overtime ${totals.overtime}`);
    assert.ok(totals.ties < totals.overtime, `ties ${totals.ties}`);
  });
});
