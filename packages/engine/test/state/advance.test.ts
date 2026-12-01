/**
 * Rule scenarios for advanceState (docs/03 §5.6 rows 1–11).
 * Positions are in tenths of a yard from the offense's own goal line (yd(25) = own 25).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RuleSetSchema, type RuleSet } from '@etoile/content';
import { advanceState, initialState, type GameState, type PlayOutcome } from '../../src/index.ts';

const rules: RuleSet = RuleSetSchema.parse(
  JSON.parse(readFileSync(new URL('../../../../content/rules.json', import.meta.url), 'utf8')),
);

const yd = (y: number) => Math.round(y * 10);

/** HOME has the ball, 1st & 10 on its own 25, mid-game. */
function scrimmage(over: Partial<GameState> = {}): GameState {
  return {
    ...initialState(rules, 'AWAY'),
    phase: 'SCRIMMAGE',
    possession: 'HOME',
    ballOn10: yd(25),
    down: 1,
    distance10: yd(10),
    driveNo: 3,
    playNo: 20,
    score: { HOME: 7, AWAY: 3 },
    ...over,
  };
}

const play = (gs: GameState, out: PlayOutcome) => advanceState(gs, out, rules);
const run = (gs: GameState, yards: number) => play(gs, { type: 'SCRIMMAGE', yards10: yd(yards) });

/** Checks possession, down, distance and spot in yards. */
function expectSeries(
  gs: GameState,
  side: 'HOME' | 'AWAY',
  down: number,
  distance: number,
  ballOn: number,
) {
  assert.equal(gs.phase, 'SCRIMMAGE');
  assert.equal(gs.possession, side);
  assert.equal(gs.down, down, 'down');
  assert.equal(gs.distance10, yd(distance), 'distance');
  assert.equal(gs.ballOn10, yd(ballOn), 'ballOn');
}

function expectKickoff(
  gs: GameState,
  kicker: 'HOME' | 'AWAY',
  phase: 'KICKOFF' | 'FREE_KICK' = 'KICKOFF',
) {
  assert.equal(gs.phase, phase);
  assert.equal(gs.possession, kicker);
  assert.equal(
    gs.ballOn10,
    yd(phase === 'KICKOFF' ? rules.kickoff.spot : rules.safetyFreeKickSpot),
  );
}

describe('initialState', () => {
  it('starts with the opening kickoff, full clock and timeouts', () => {
    const gs = initialState(rules, 'HOME');
    expectKickoff(gs, 'HOME');
    assert.equal(gs.period, 1);
    assert.equal(gs.clock, rules.game.periodSeconds);
    assert.deepEqual(gs.score, { HOME: 0, AWAY: 0 });
    assert.deepEqual(gs.timeouts, { HOME: rules.timeouts.perHalf, AWAY: rules.timeouts.perHalf });
    assert.equal(gs.playNo, 0);
  });
});

describe('advance, downs and distance (§5.6 rows 1, 3, 4)', () => {
  it('counts a down when the line is not reached', () => {
    expectSeries(run(scrimmage(), 4), 'HOME', 2, 6, 29);
  });

  it('keeps tenths of a yard', () => {
    const gs = play(scrimmage(), { type: 'SCRIMMAGE', yards10: 37 });
    assert.equal(gs.ballOn10, 287);
    assert.equal(gs.distance10, 63);
  });

  it('gives a first down when the line is reached exactly', () => {
    expectSeries(
      run(scrimmage({ down: 3, distance10: yd(2), ballOn10: yd(40) }), 2),
      'HOME',
      1,
      10,
      42,
    );
  });

  it('adds a down after a loss', () => {
    expectSeries(
      run(scrimmage({ down: 2, distance10: yd(6), ballOn10: yd(30) }), -3),
      'HOME',
      3,
      9,
      27,
    );
  });

  it('converts on 4th down', () => {
    expectSeries(
      run(scrimmage({ down: 4, distance10: yd(1), ballOn10: yd(50) }), 3),
      'HOME',
      1,
      10,
      53,
    );
  });

  it('turns the ball over on downs, flipping the field', () => {
    const before = scrimmage({ down: 4, distance10: yd(3), ballOn10: yd(60) });
    const gs = run(before, 1);
    expectSeries(gs, 'AWAY', 1, 10, 39);
    assert.equal(gs.driveNo, before.driveNo + 1);
  });

  it('counts every play', () => {
    assert.equal(run(scrimmage(), 4).playNo, 21);
  });
});

describe('goal to go (§5.6 row 3)', () => {
  it('sets the distance to the goal line for a first down inside the 10', () => {
    // 1st & 3 on the opponent 15: +7 reaches the line → 1st & goal on the 8.
    expectSeries(run(scrimmage({ ballOn10: yd(85), distance10: yd(3) }), 7), 'HOME', 1, 8, 92);
  });

  it('keeps counting downs towards the goal line', () => {
    const gs = run(scrimmage({ ballOn10: yd(95), distance10: yd(5) }), 2);
    expectSeries(gs, 'HOME', 2, 3, 97);
  });

  it('a first down exactly at the 10 is a normal 1st & 10', () => {
    expectSeries(run(scrimmage({ ballOn10: yd(85), distance10: yd(5) }), 5), 'HOME', 1, 10, 90);
  });
});

describe('touchdown (§5.6 row 2)', () => {
  it('scores 6 and moves to the try', () => {
    const gs = run(scrimmage({ ballOn10: yd(90) }), 10);
    assert.deepEqual(gs.score, { HOME: 13, AWAY: 3 });
    assert.equal(gs.phase, 'PAT');
    assert.equal(gs.possession, 'HOME');
    assert.equal(gs.ballOn10, yd(100 - rules.pat.kickSpot));
  });

  it('scores when the gain goes past the goal line', () => {
    assert.equal(run(scrimmage({ ballOn10: yd(95) }), 30).score.HOME, 13);
  });
});

describe('safety (§5.6 row 5)', () => {
  it('gives the defense 2 and a free kick from the 20 by the team scored on', () => {
    const gs = run(scrimmage({ ballOn10: yd(2) }), -3);
    assert.deepEqual(gs.score, { HOME: 7, AWAY: 5 });
    expectKickoff(gs, 'HOME', 'FREE_KICK');
  });

  it('a tackle exactly on the goal line is a safety', () => {
    assert.equal(run(scrimmage({ ballOn10: yd(1) }), -1).phase, 'FREE_KICK');
  });

  it('the free kick after a safety uses the kickoff touchback spot', () => {
    const free = run(scrimmage({ ballOn10: yd(2) }), -3);
    expectSeries(
      play(free, { type: 'KICKOFF', result: 'TOUCHBACK' }),
      'AWAY',
      1,
      10,
      rules.kickoff.touchbackSpot,
    );
  });
});

describe('interceptions and lost fumbles (§5.6 row 6)', () => {
  it('changes possession where the return ends', () => {
    const gs = play(scrimmage({ ballOn10: yd(30) }), {
      type: 'TURNOVER',
      kind: 'INTERCEPTION',
      at10: yd(55),
      return10: yd(12),
    });
    expectSeries(gs, 'AWAY', 1, 10, 57);
    assert.equal(gs.driveNo, 4);
  });

  it('a return into the end zone is a touchdown for the defense', () => {
    const gs = play(scrimmage({ ballOn10: yd(30) }), {
      type: 'TURNOVER',
      kind: 'INTERCEPTION',
      at10: yd(40),
      return10: yd(40),
    });
    assert.deepEqual(gs.score, { HOME: 7, AWAY: 9 });
    assert.equal(gs.phase, 'PAT');
    assert.equal(gs.possession, 'AWAY');
  });

  it('an interception in the end zone that is not returned out is a touchback', () => {
    const gs = play(scrimmage({ ballOn10: yd(80) }), {
      type: 'TURNOVER',
      kind: 'INTERCEPTION',
      at10: yd(105),
      return10: yd(3),
    });
    expectSeries(gs, 'AWAY', 1, 10, rules.turnoverTouchbackSpot);
  });

  it('an end-zone interception returned out is spotted where the return ends', () => {
    const gs = play(scrimmage({ ballOn10: yd(80) }), {
      type: 'TURNOVER',
      kind: 'INTERCEPTION',
      at10: yd(102),
      return10: yd(10),
    });
    expectSeries(gs, 'AWAY', 1, 10, 8);
  });

  it('a lost fumble is spotted the same way', () => {
    const gs = play(scrimmage({ ballOn10: yd(30) }), {
      type: 'TURNOVER',
      kind: 'FUMBLE',
      at10: yd(34),
      return10: 0,
    });
    expectSeries(gs, 'AWAY', 1, 10, 66);
  });

  it('a fumble recovered by the defense in the offense end zone is a touchdown', () => {
    const gs = play(scrimmage({ ballOn10: yd(3) }), {
      type: 'TURNOVER',
      kind: 'FUMBLE',
      at10: yd(-2),
      return10: 0,
    });
    assert.equal(gs.score.AWAY, 9);
    assert.equal(gs.phase, 'PAT');
  });
});

describe('punts (§5.6 row 7)', () => {
  const fourth = () => scrimmage({ down: 4, distance10: yd(8), ballOn10: yd(35) });

  it('a touchback puts the receiving team on its 20', () => {
    expectSeries(
      play(fourth(), { type: 'PUNT', result: 'TOUCHBACK' }),
      'AWAY',
      1,
      10,
      rules.punt.touchbackSpot,
    );
  });

  it('the receiving team starts where the return ends', () => {
    const gs = play(fourth(), { type: 'PUNT', result: 'RETURN', end10: yd(78) });
    expectSeries(gs, 'AWAY', 1, 10, 22);
    assert.equal(gs.driveNo, 4);
  });

  it('a punt downed in the receiving end zone is a touchback', () => {
    expectSeries(
      play(fourth(), { type: 'PUNT', result: 'RETURN', end10: yd(101) }),
      'AWAY',
      1,
      10,
      20,
    );
  });

  it('a punt return touchdown scores for the receiving team', () => {
    const gs = play(fourth(), { type: 'PUNT', result: 'RETURN', end10: yd(-1) });
    assert.equal(gs.score.AWAY, 9);
    assert.equal(gs.possession, 'AWAY');
    assert.equal(gs.phase, 'PAT');
  });

  it('a muff recovered by the kicking team is its first down', () => {
    const gs = play(fourth(), { type: 'PUNT', result: 'KICKING_RECOVERS', end10: yd(75) });
    expectSeries(gs, 'HOME', 1, 10, 75);
    assert.equal(gs.driveNo, 3, 'same drive continues');
  });
});

describe('field goals (§5.6 row 8)', () => {
  it('a good kick scores 3 and the kicking team kicks off', () => {
    const gs = play(scrimmage({ down: 4, ballOn10: yd(70) }), { type: 'FIELD_GOAL', good: true });
    assert.equal(gs.score.HOME, 10);
    expectKickoff(gs, 'HOME');
  });

  it('a miss gives the ball at the spot of the kick', () => {
    // LOS at the opponent 35 (own 65): kick from own 58 → opponent ball on its 42.
    const gs = play(scrimmage({ down: 4, ballOn10: yd(65) }), { type: 'FIELD_GOAL', good: false });
    expectSeries(gs, 'AWAY', 1, 10, 100 - (65 - rules.fieldGoal.snapDepth));
    assert.equal(gs.driveNo, 4);
  });

  it('a miss from close range gives the ball at the 20 instead', () => {
    const gs = play(scrimmage({ down: 4, ballOn10: yd(92) }), { type: 'FIELD_GOAL', good: false });
    expectSeries(gs, 'AWAY', 1, 10, rules.fieldGoal.missMinSpot);
  });
});

describe('try after touchdown (§5.6 row 9)', () => {
  const pat = () => run(scrimmage({ ballOn10: yd(95) }), 5); // HOME 13

  it('kick good is 1, then the scoring team kicks off', () => {
    const gs = play(pat(), { type: 'PAT', attempt: 'KICK', good: true });
    assert.equal(gs.score.HOME, 14);
    expectKickoff(gs, 'HOME');
  });

  it('kick missed scores nothing', () => {
    assert.equal(play(pat(), { type: 'PAT', attempt: 'KICK', good: false }).score.HOME, 13);
  });

  it('two-point conversion good is 2, failed is 0', () => {
    assert.equal(play(pat(), { type: 'PAT', attempt: 'TWO_POINT', good: true }).score.HOME, 15);
    assert.equal(play(pat(), { type: 'PAT', attempt: 'TWO_POINT', good: false }).score.HOME, 13);
  });

  it('a defensive return scores 2 for the defense; the touchdown team still kicks off', () => {
    const gs = play(pat(), { type: 'PAT', attempt: 'TWO_POINT', good: false, defenseReturn: true });
    assert.deepEqual(gs.score, { HOME: 13, AWAY: 5 });
    expectKickoff(gs, 'HOME');
  });
});

describe('kickoffs (§5.6 row 10)', () => {
  const kickoff = () =>
    play(run(scrimmage({ ballOn10: yd(95) }), 5), { type: 'PAT', attempt: 'KICK', good: true });

  it('a touchback puts the receiving team on its 35', () => {
    const gs = play(kickoff(), { type: 'KICKOFF', result: 'TOUCHBACK' });
    expectSeries(gs, 'AWAY', 1, 10, rules.kickoff.touchbackSpot);
    assert.equal(gs.driveNo, 4);
  });

  it('a kick short of the landing zone gives the ball at the 40', () => {
    expectSeries(
      play(kickoff(), { type: 'KICKOFF', result: 'SHORT' }),
      'AWAY',
      1,
      10,
      rules.kickoff.shortSpot,
    );
  });

  it('a return starts the drive where it ends', () => {
    expectSeries(
      play(kickoff(), { type: 'KICKOFF', result: 'RETURN', end10: yd(28) }),
      'AWAY',
      1,
      10,
      28,
    );
  });

  it('a return downed in the end zone is a touchback', () => {
    expectSeries(
      play(kickoff(), { type: 'KICKOFF', result: 'RETURN', end10: yd(-1) }),
      'AWAY',
      1,
      10,
      35,
    );
  });

  it('a kickoff return touchdown scores for the receiving team', () => {
    const gs = play(kickoff(), { type: 'KICKOFF', result: 'RETURN', end10: yd(100) });
    assert.equal(gs.score.AWAY, 9);
    assert.equal(gs.phase, 'PAT');
    assert.equal(gs.possession, 'AWAY');
  });

  it('an onside kick recovered by the kicking team is its first down', () => {
    expectSeries(
      play(kickoff(), { type: 'KICKOFF', result: 'ONSIDE_RECOVERED', end10: yd(47) }),
      'HOME',
      1,
      10,
      47,
    );
  });
});

describe('penalties (§5.6 row 11)', () => {
  const pen = (gs: GameState, by: 'OFFENSE' | 'DEFENSE', yards: number, extra: object = {}) =>
    play(gs, { type: 'PENALTY', by, yards10: yd(yards), ...extra });

  it('an offensive foul replays the down with a longer distance', () => {
    expectSeries(pen(scrimmage({ ballOn10: yd(30) }), 'OFFENSE', 5), 'HOME', 1, 15, 25);
    expectSeries(
      pen(scrimmage({ down: 3, distance10: yd(4), ballOn10: yd(50) }), 'OFFENSE', 10),
      'HOME',
      3,
      14,
      40,
    );
  });

  it('half the distance to the goal when the penalty is longer', () => {
    expectSeries(pen(scrimmage({ ballOn10: yd(6) }), 'OFFENSE', 10), 'HOME', 1, 13, 3);
  });

  it('a defensive foul that reaches the line is a first down', () => {
    expectSeries(
      pen(scrimmage({ down: 2, distance10: yd(3), ballOn10: yd(40) }), 'DEFENSE', 5),
      'HOME',
      1,
      10,
      45,
    );
  });

  it('a defensive foul short of the line keeps the down', () => {
    expectSeries(pen(scrimmage({ ballOn10: yd(40) }), 'DEFENSE', 5), 'HOME', 1, 5, 45);
  });

  it('an automatic first down is a first down even short of the line', () => {
    const gs = pen(scrimmage({ down: 3, distance10: yd(8), ballOn10: yd(40) }), 'DEFENSE', 5, {
      autoFirstDown: true,
    });
    expectSeries(gs, 'HOME', 1, 10, 45);
  });

  it('half the distance for the defense too', () => {
    const gs = pen(scrimmage({ down: 2, distance10: yd(4), ballOn10: yd(96) }), 'DEFENSE', 15, {
      autoFirstDown: true,
    });
    expectSeries(gs, 'HOME', 1, 2, 98);
  });

  it('pass interference is a spot foul with a first down', () => {
    const gs = pen(scrimmage({ ballOn10: yd(40) }), 'DEFENSE', 0, {
      autoFirstDown: true,
      spot10: yd(72),
    });
    expectSeries(gs, 'HOME', 1, 10, 72);
  });

  it('pass interference in the end zone puts the ball on the 1', () => {
    const gs = pen(scrimmage({ ballOn10: yd(80) }), 'DEFENSE', 0, {
      autoFirstDown: true,
      spot10: yd(104),
    });
    expectSeries(gs, 'HOME', 1, 1, 99);
  });
});

describe('advanceState itself', () => {
  it('does not modify the previous state', () => {
    const before = scrimmage({ ballOn10: yd(90) });
    const copy = structuredClone(before);
    run(before, 10);
    assert.deepEqual(before, copy);
  });

  it('reads the spots from the rules, not from the code', () => {
    const custom: RuleSet = { ...rules, kickoff: { ...rules.kickoff, touchbackSpot: 30 } };
    const ko = initialState(custom, 'HOME');
    assert.equal(
      advanceState(ko, { type: 'KICKOFF', result: 'TOUCHBACK' }, custom).ballOn10,
      yd(30),
    );
  });

  it('rejects an outcome that does not fit the phase', () => {
    assert.throws(
      () => play(initialState(rules, 'HOME'), { type: 'SCRIMMAGE', yards10: 0 }),
      /KICKOFF/,
    );
    assert.throws(
      () => play(scrimmage(), { type: 'PAT', attempt: 'KICK', good: true }),
      /SCRIMMAGE/,
    );
  });
});
