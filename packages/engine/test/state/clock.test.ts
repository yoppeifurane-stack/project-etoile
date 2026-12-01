/**
 * Clock, periods and overtime scenarios (docs/03 §2.1, §5.6 rows 12–14, §10).
 * Clock values are whole seconds left in the period.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BalanceSchema, RuleSetSchema, type BalanceConfig, type RuleSet } from '@etoile/content';
import {
  afterPlay,
  beforeSnap,
  callTimeout,
  coinToss,
  createRng,
  initialState,
  type GameState,
  type MatchRules,
  type PlayOutcome,
  type Tempo,
} from '../../src/index.ts';

const read = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/${file}`, import.meta.url), 'utf8'));
const rules: RuleSet = RuleSetSchema.parse(read('rules.json'));
const balance: BalanceConfig = BalanceSchema.parse(read('balance.json'));
const season: MatchRules = { rules, balance, playoff: false };
const playoff: MatchRules = { rules, balance, playoff: true };

const yd = (y: number) => Math.round(y * 10);
const rng = (seed = 1n) => createRng(seed, 'clock-test');

/** HOME has the ball, 1st & 10 on its own 25, clock running in the 1st quarter. */
function mid(over: Partial<GameState> = {}): GameState {
  return {
    ...initialState(rules, 'AWAY'),
    phase: 'SCRIMMAGE',
    possession: 'HOME',
    ballOn10: yd(25),
    down: 1,
    distance10: yd(10),
    clock: 600,
    clockStatus: 'RUNNING',
    driveNo: 3,
    playNo: 20,
    score: { HOME: 7, AWAY: 3 },
    ...over,
  };
}

/** An overtime scrimmage state: HOME received first, score tied 20–20. */
function ot(over: Partial<GameState> = {}): GameState {
  return mid({
    period: 5,
    clock: 500,
    score: { HOME: 20, AWAY: 20 },
    timeouts: { HOME: 2, AWAY: 2 },
    otState: { firstPossession: 'HOME', possessionsDone: { HOME: 0, AWAY: 0 }, suddenDeath: false },
    ...over,
  });
}

const gain = (yards: number, seconds = 6, extra: object = {}): PlayOutcome => ({
  type: 'SCRIMMAGE',
  yards10: yd(yards),
  seconds,
  ...extra,
});
const after = (gs: GameState, out: PlayOutcome, m: MatchRules = season) =>
  afterPlay(gs, out, m, rng());

function runoffs(gs: GameState, tempo: Tempo, n = 300): number[] {
  const r = rng(7n);
  return Array.from({ length: n }, () => gs.clock - beforeSnap(gs, tempo, season, r).clock);
}

describe('time before the snap (§10.2)', () => {
  it('runs the tempo time while the clock is running', () => {
    for (const [tempo, range] of [
      ['HURRY', balance.clock.hurry],
      ['NORMAL', balance.clock.normal],
      ['MILK', balance.clock.milk],
    ] as const) {
      const r = runoffs(mid(), tempo);
      assert.equal(Math.min(...r), range.min, tempo);
      assert.equal(Math.max(...r), range.max, tempo);
      assert.ok(r.every(Number.isInteger));
    }
  });

  it('runs 8 seconds less after an early out of bounds (restart when ready)', () => {
    const r = runoffs(mid({ clockStatus: 'RESTART_ON_READY' }), 'NORMAL');
    const d = balance.clock.oobRestartDiscount;
    assert.equal(Math.min(...r), balance.clock.normal.min - d);
    assert.equal(Math.max(...r), balance.clock.normal.max - d);
  });

  it('runs nothing while the clock is stopped', () => {
    assert.deepEqual(runoffs(mid({ clockStatus: 'STOPPED' }), 'MILK', 5), [0, 0, 0, 0, 0]);
  });

  it('is the same for the same seed', () => {
    assert.deepEqual(
      beforeSnap(mid(), 'NORMAL', season, rng(9n)),
      beforeSnap(mid(), 'NORMAL', season, rng(9n)),
    );
  });

  it('stops at 2:00 when the runoff crosses the two-minute warning', () => {
    const gs = beforeSnap(mid({ period: 2, clock: 130 }), 'NORMAL', season, rng());
    assert.equal(gs.clock, 120);
    assert.equal(gs.clockStatus, 'STOPPED');
    assert.equal(gs.twoMinuteWarningDone[2], true);
  });

  it('has no two-minute warning in the 1st and 3rd quarters, and only one per half', () => {
    assert.ok(beforeSnap(mid({ period: 1, clock: 130 }), 'NORMAL', season, rng()).clock < 120);
    assert.ok(beforeSnap(mid({ period: 3, clock: 130 }), 'NORMAL', season, rng()).clock < 120);
    const done = mid({ period: 4, clock: 130, twoMinuteWarningDone: { 2: true, 4: true } });
    assert.ok(beforeSnap(done, 'NORMAL', season, rng()).clock < 120);
  });

  it('ends the period without a play when the runoff takes the rest of the clock', () => {
    const gs = beforeSnap(mid({ clock: 20, down: 3, distance10: yd(4) }), 'NORMAL', season, rng());
    assert.equal(gs.period, 2);
    assert.equal(gs.clock, rules.game.periodSeconds);
    assert.equal(gs.possession, 'HOME');
    assert.equal(gs.down, 3);
    assert.equal(gs.ballOn10, yd(25));
  });

  it('a kneel-down can run out the game', () => {
    const gs = beforeSnap(
      mid({ period: 4, clock: 25, twoMinuteWarningDone: { 2: true, 4: true } }),
      'MILK',
      season,
      rng(),
    );
    assert.equal(gs.phase, 'END');
    assert.equal(gs.result, 'HOME');
  });
});

describe('time during the play and when the clock stops (§2.1, §10.1)', () => {
  it('a play in bounds keeps the clock running', () => {
    const gs = after(mid(), gain(4, 6));
    assert.equal(gs.clock, 594);
    assert.equal(gs.clockStatus, 'RUNNING');
  });

  it('stops on an incomplete pass', () => {
    assert.equal(after(mid(), gain(0, 5, { incomplete: true })).clockStatus, 'STOPPED');
  });

  it('stops on a score, a change of possession and a penalty', () => {
    assert.equal(after(mid({ ballOn10: yd(95) }), gain(5)).clockStatus, 'STOPPED');
    assert.equal(after(mid({ down: 4, distance10: yd(5) }), gain(1)).clockStatus, 'STOPPED');
    const pick: PlayOutcome = {
      type: 'TURNOVER',
      kind: 'INTERCEPTION',
      at10: yd(50),
      return10: 0,
      seconds: 5,
    };
    assert.equal(after(mid(), pick).clockStatus, 'STOPPED');
    assert.equal(
      after(mid(), { type: 'PUNT', result: 'TOUCHBACK', seconds: 9 }).clockStatus,
      'STOPPED',
    );
    assert.equal(
      after(mid(), { type: 'PENALTY', by: 'OFFENSE', yards10: yd(5) }).clockStatus,
      'STOPPED',
    );
  });

  it('out of bounds restarts on the ready signal early in the game', () => {
    assert.equal(
      after(mid({ period: 1 }), gain(6, 5, { outOfBounds: true })).clockStatus,
      'RESTART_ON_READY',
    );
    assert.equal(
      after(mid({ period: 2, clock: 130 }), gain(6, 5, { outOfBounds: true })).clockStatus,
      'RESTART_ON_READY',
    );
    assert.equal(
      after(mid({ period: 4, clock: 310 }), gain(6, 5, { outOfBounds: true })).clockStatus,
      'RESTART_ON_READY',
    );
  });

  it('out of bounds stops the clock under 2:00 of the 2nd and 5:00 of the 4th quarter', () => {
    const done = { twoMinuteWarningDone: { 2: true, 4: true } };
    assert.equal(
      after(mid({ period: 2, clock: 110, ...done }), gain(6, 5, { outOfBounds: true })).clockStatus,
      'STOPPED',
    );
    assert.equal(
      after(mid({ period: 4, clock: 302 }), gain(6, 5, { outOfBounds: true })).clockStatus,
      'STOPPED',
    );
  });

  it('out of bounds in overtime follows the 4th-quarter rule', () => {
    assert.equal(
      after(ot({ clock: 290 }), gain(6, 5, { outOfBounds: true })).clockStatus,
      'STOPPED',
    );
    assert.equal(
      after(ot({ clock: 500 }), gain(6, 5, { outOfBounds: true })).clockStatus,
      'RESTART_ON_READY',
    );
  });

  it('stops after a play that crosses the two-minute warning', () => {
    const gs = after(mid({ period: 4, clock: 125 }), gain(3, 8));
    assert.equal(gs.clock, 117);
    assert.equal(gs.clockStatus, 'STOPPED');
    assert.equal(gs.twoMinuteWarningDone[4], true);
  });

  it('the try after a touchdown takes no time', () => {
    const td = after(mid({ ballOn10: yd(95), clock: 300 }), gain(5, 4));
    const gs = after(td, { type: 'PAT', attempt: 'KICK', good: true, seconds: 5 });
    assert.equal(gs.clock, 296);
  });
});

describe('timeouts', () => {
  it('stops the clock and uses one timeout', () => {
    const gs = callTimeout(mid(), 'AWAY');
    assert.equal(gs.clockStatus, 'STOPPED');
    assert.deepEqual(gs.timeouts, { HOME: 3, AWAY: 2 });
  });

  it('cannot be called without timeouts left', () => {
    assert.throws(
      () => callTimeout(mid({ timeouts: { HOME: 0, AWAY: 3 } }), 'HOME'),
      /no timeouts/,
    );
  });
});

describe('end of a period (§5.6 row 12)', () => {
  it('the 1st quarter ends and the drive carries over', () => {
    const gs = after(mid({ clock: 5 }), gain(4, 6));
    assert.equal(gs.period, 2);
    assert.equal(gs.clock, rules.game.periodSeconds);
    assert.equal(gs.possession, 'HOME');
    assert.equal(gs.down, 2);
    assert.equal(gs.ballOn10, yd(29));
    assert.equal(gs.clockStatus, 'STOPPED');
  });

  it('the 3rd quarter ends the same way', () => {
    assert.equal(after(mid({ period: 3, clock: 3 }), gain(2, 5)).period, 4);
  });

  it('halftime: timeouts reset and the first-half receiver kicks off', () => {
    const gs = after(
      mid({
        period: 2,
        clock: 4,
        timeouts: { HOME: 1, AWAY: 0 },
        twoMinuteWarningDone: { 2: true, 4: false },
      }),
      gain(2, 5),
    );
    assert.equal(gs.period, 3);
    assert.equal(gs.phase, 'KICKOFF');
    assert.equal(gs.possession, 'HOME'); // AWAY kicked the opening kickoff
    assert.equal(gs.ballOn10, yd(rules.kickoff.spot));
    assert.deepEqual(gs.timeouts, { HOME: 3, AWAY: 3 });
  });

  it('the game ends after the 4th quarter with a winner', () => {
    const gs = after(
      mid({ period: 4, clock: 4, twoMinuteWarningDone: { 2: true, 4: true } }),
      gain(2, 5),
    );
    assert.equal(gs.phase, 'END');
    assert.equal(gs.result, 'HOME');
  });

  it('a tie after the 4th quarter goes to overtime with a coin toss', () => {
    const tied = mid({
      period: 4,
      clock: 4,
      score: { HOME: 17, AWAY: 17 },
      twoMinuteWarningDone: { 2: true, 4: true },
    });
    const gs = afterPlay(tied, gain(2, 5), season, rng(3n));
    assert.equal(gs.period, 5);
    assert.equal(gs.clock, rules.overtime.regular.periodSeconds);
    assert.equal(gs.phase, 'KICKOFF');
    assert.deepEqual(gs.timeouts, {
      HOME: rules.timeouts.perOvertime,
      AWAY: rules.timeouts.perOvertime,
    });
    assert.equal(gs.otState?.firstPossession, coinToss(rng(3n)));
    assert.equal(gs.possession, gs.otState?.firstPossession === 'HOME' ? 'AWAY' : 'HOME');
    assert.equal(
      afterPlay(tied, gain(2, 5), playoff, rng(3n)).clock,
      rules.overtime.playoff.periodSeconds,
    );
  });

  it('the coin toss uses the match rng and can go either way', () => {
    const results = new Set(Array.from({ length: 20 }, (_, i) => coinToss(rng(BigInt(i)))));
    assert.deepEqual([...results].sort(), ['AWAY', 'HOME']);
  });
});

describe('plays after time runs out', () => {
  it('a touchdown on the last play still gets its try, then the period ends', () => {
    const td = after(
      mid({ period: 2, clock: 4, ballOn10: yd(90), twoMinuteWarningDone: { 2: true, 4: false } }),
      gain(10, 6),
    );
    assert.equal(td.phase, 'PAT');
    assert.equal(td.clock, 0);
    assert.equal(td.period, 2);
    const gs = after(td, { type: 'PAT', attempt: 'KICK', good: true });
    assert.equal(gs.score.HOME, 14);
    assert.equal(gs.period, 3); // halftime came after the try
  });

  it('a defensive foul on the last play gives one untimed down', () => {
    const last = mid({ clock: 3 });
    const gs = after(last, { type: 'PENALTY', by: 'DEFENSE', yards10: yd(5), seconds: 6 });
    assert.equal(gs.period, 1);
    assert.equal(gs.clock, 0);
    assert.equal(gs.untimedDown, true);
    assert.equal(beforeSnap(gs, 'HURRY', season, rng()).clock, 0);
    const end = after(gs, gain(3, 5));
    assert.equal(end.period, 2);
    assert.equal(end.untimedDown, false);
  });

  it('an offensive foul on the last play ends the period', () => {
    assert.equal(
      after(mid({ clock: 3 }), { type: 'PENALTY', by: 'OFFENSE', yards10: yd(10), seconds: 6 })
        .period,
      2,
    );
  });

  it('no more plays after the end of the game', () => {
    const end = after(
      mid({ period: 4, clock: 4, twoMinuteWarningDone: { 2: true, 4: true } }),
      gain(2, 5),
    );
    assert.throws(() => after(end, gain(1)), /END/);
    assert.throws(() => beforeSnap(end, 'NORMAL', season, rng()), /END/);
  });
});

describe('overtime (§5.6 row 14)', () => {
  const pat = (gs: GameState) => after(gs, { type: 'PAT', attempt: 'KICK', good: true });
  const touchback = (gs: GameState) => after(gs, { type: 'KICKOFF', result: 'TOUCHBACK' });
  const fg = (gs: GameState) => after(gs, { type: 'FIELD_GOAL', good: true, seconds: 5 });

  it('a first-possession touchdown gives the other team a possession', () => {
    const td = after(ot({ ballOn10: yd(90) }), gain(10));
    assert.equal(td.phase, 'PAT');
    const ko = pat(td);
    assert.equal(ko.phase, 'KICKOFF');
    assert.deepEqual(ko.otState?.possessionsDone, { HOME: 1, AWAY: 0 });
  });

  it('touchdown answered by a touchdown goes to sudden death; the next score wins', () => {
    const homeDone = pat(after(ot({ ballOn10: yd(90) }), gain(10))); // 27–20
    const away = touchback(homeDone);
    const awayTd = after({ ...away, ballOn10: yd(95) }, gain(5)); // 27–26
    assert.equal(awayTd.phase, 'PAT');
    const tied = pat(awayTd); // 27–27, AWAY kicks off
    assert.equal(tied.phase, 'KICKOFF');
    assert.equal(tied.otState?.suddenDeath, true);
    const home = touchback(tied);
    const end = fg({ ...home, ballOn10: yd(70), down: 4 });
    assert.equal(end.phase, 'END');
    assert.equal(end.result, 'HOME');
  });

  it('a field goal answered by a touchdown ends the game at once, without a try', () => {
    const away = touchback(fg(ot({ ballOn10: yd(70), down: 4 }))); // 23–20
    const end = after({ ...away, ballOn10: yd(95) }, gain(5));
    assert.equal(end.phase, 'END');
    assert.equal(end.result, 'AWAY');
    assert.deepEqual(end.score, { HOME: 23, AWAY: 26 });
  });

  it('a field goal wins when the other team does not score on its possession', () => {
    const away = touchback(fg(ot({ ballOn10: yd(70), down: 4 })));
    const end = after({ ...away, down: 4 }, { type: 'PUNT', result: 'TOUCHBACK', seconds: 9 });
    assert.equal(end.phase, 'END');
    assert.equal(end.result, 'HOME');
  });

  it('a field goal answered by a field goal goes to sudden death', () => {
    const away = touchback(fg(ot({ ballOn10: yd(70), down: 4 })));
    const tied = fg({ ...away, ballOn10: yd(70), down: 4 });
    assert.equal(tied.phase, 'KICKOFF');
    assert.equal(tied.otState?.suddenDeath, true);
  });

  it('the defense scoring on the first possession ends the game', () => {
    const pick: PlayOutcome = {
      type: 'TURNOVER',
      kind: 'INTERCEPTION',
      at10: yd(30),
      return10: yd(30),
      seconds: 7,
    };
    const end = after(ot(), pick);
    assert.equal(end.phase, 'END');
    assert.equal(end.result, 'AWAY');
    const safety = after(ot({ ballOn10: yd(2) }), gain(-3));
    assert.equal(safety.phase, 'END');
    assert.equal(safety.result, 'AWAY');
  });

  it('a touchdown in sudden death ends the game without a try', () => {
    const sd = ot({
      ballOn10: yd(95),
      otState: {
        firstPossession: 'HOME',
        possessionsDone: { HOME: 1, AWAY: 1 },
        suddenDeath: true,
      },
    });
    const end = after(sd, gain(5));
    assert.equal(end.phase, 'END');
    assert.equal(end.result, 'HOME');
  });

  it('a regular-season overtime that runs out tied is a tie', () => {
    const end = after(ot({ clock: 4 }), gain(2, 5));
    assert.equal(end.phase, 'END');
    assert.equal(end.result, 'TIE');
  });

  it('an overtime that runs out with a lead is won', () => {
    const away = touchback(fg(ot({ ballOn10: yd(70), down: 4 })));
    const end = after({ ...away, clock: 4 }, gain(3, 5));
    assert.equal(end.result, 'HOME');
  });

  it('playoff overtime continues into another period', () => {
    const gs = after(ot({ clock: 4 }), gain(2, 5), playoff);
    assert.equal(gs.period, 6);
    assert.equal(gs.clock, rules.overtime.playoff.periodSeconds);
    assert.equal(gs.possession, 'HOME');
    assert.equal(gs.down, 2);
    assert.equal(gs.phase, 'SCRIMMAGE');
  });
});
