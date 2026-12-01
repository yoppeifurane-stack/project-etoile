/**
 * Game management: 4th down, two-point tries, tempo, kneels, spikes, last-second kicks, onside
 * and deep kickoffs, timeouts (docs/03 §11.5, §8.1, §8.5; T1-19; 4th down by EP T1-25).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  callKind,
  canKneelOut,
  chooseTempo,
  createRng,
  fourthDownCall,
  fourthDownValues,
  initialState,
  kickoffStrategy,
  standardTeam,
  timeoutCall,
  twoPointGo,
  type GameState,
  type ManagementInput,
  type TeamSnapshot,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const { balance, rules, epTable } = content();
const A = balance.ai;
const home = standardTeam('HOME');
const away = standardTeam('AWAY');
const coach = (gm: number) => ({
  offPlaycalling: 50,
  defPlaycalling: 50,
  adaptability: 50,
  gameManagement: gm,
  discipline: 50,
});
const sure: TeamSnapshot = { ...home, coach: coach(100) };
const plan = (over: Partial<NonNullable<TeamSnapshot['plan']>>): TeamSnapshot => ({
  ...sure,
  plan: {
    passRatio: 50,
    deepShots: 'STANDARD',
    aggression: 'STANDARD',
    featured: [],
    qbDiscretion: 'STANDARD',
    tempo: 'NORMAL',
    ...over,
  },
});
const base: GameState = {
  ...initialState(rules, 'AWAY'),
  phase: 'SCRIMMAGE',
  possession: 'HOME',
  ballOn10: 250,
  down: 4,
  distance10: 10,
  period: 1,
  clock: 600,
};
const at = (ballOn: number, toGo: number, over: Partial<GameState> = {}): GameState => ({
  ...base,
  ballOn10: ballOn * 10,
  distance10: toGo * 10,
  ...over,
});
const input = (state: GameState, over: Partial<ManagementInput> = {}): ManagementInput => ({
  state,
  offense: sure,
  defense: away,
  rules,
  balance,
  rng: createRng(1n, 'mgmt-test'),
  ...over,
});
const fourth = (
  ballOn: number,
  toGo: number,
  over: Partial<ManagementInput> = {},
  st: Partial<GameState> = {},
) => fourthDownCall(input(at(ballOn, toGo, st), over));

describe('4th down (docs/03 §11.5, T1-25)', () => {
  const values = (ballOn: number, toGo: number, over: Partial<ManagementInput> = {}) =>
    fourthDownValues(input(at(ballOn, toGo), { epTable, ...over }));

  it('takes the choice worth the most by expected points (the measured table)', () => {
    assert.equal(fourth(20, 10, { epTable }), 'PUNT');
    assert.equal(fourth(75, 8, { epTable }), 'FIELD_GOAL');
    assert.equal(fourth(97, 1, { epTable }), 'GO');
    assert.equal(fourth(55, 1, { epTable }), 'GO');
    const v = values(97, 1);
    assert.ok(v.GO + A.goBias.STANDARD > v.FIELD_GOAL);
  });

  it('a better chance to convert makes going worth more; a sure miss makes it worth less', () => {
    const sureThing = { ...epTable, conversion: epTable.conversion.map(() => 1) };
    const never = { ...epTable, conversion: epTable.conversion.map(() => 0) };
    assert.ok(values(40, 4, { epTable: sureThing }).GO > values(40, 4).GO);
    assert.equal(fourth(40, 1, { epTable: never }), 'PUNT');
    assert.equal(fourth(30, 10, { epTable: sureThing }), 'GO');
  });

  it('a field goal is worth more with a better kicker', () => {
    const leg = (v: number): TeamSnapshot => ({
      ...sure,
      players: sure.players.map((p) =>
        p.position === 'K' ? { ...p, attrs: { ...p.attrs, KPW: v, KAC: v } } : p,
      ),
    });
    assert.ok(
      values(62, 8, { offense: leg(99) }).FIELD_GOAL >
        values(62, 8, { offense: leg(30) }).FIELD_GOAL,
    );
  });

  it('aggressive goes at least as often as standard, standard at least as often as cautious', () => {
    const count = (aggression: 'CAUTIOUS' | 'STANDARD' | 'AGGRESSIVE') => {
      let go = 0;
      for (let ballOn = 20; ballOn <= 95; ballOn += 5)
        for (const toGo of [1, 2, 3, 5])
          if (fourth(ballOn, toGo, { epTable, offense: plan({ aggression }) }) === 'GO') go++;
      return go;
    };
    const [c, s, g] = [count('CAUTIOUS'), count('STANDARD'), count('AGGRESSIVE')];
    assert.ok(c <= s && s <= g && c < g, `${c} ${s} ${g}`);
  });

  it('without a table, the approximation and ep.conversion decide', () => {
    assert.equal(fourth(20, 10), 'PUNT');
    assert.ok(['GO', 'PUNT', 'FIELD_GOAL'].includes(fourth(60, 2)));
  });

  it('late and behind by more than the possessions left allow: go for it', () => {
    const late = { period: 4, clock: 100, score: { HOME: 0, AWAY: 14 } };
    assert.equal(fourth(30, 6, {}, late), 'GO');
  });

  it('a weak game manager sometimes turns cautious; a perfect one never', () => {
    const calls = (gm: number) =>
      Array.from({ length: 600 }, (_, i) =>
        fourthDownCall(
          input(at(97, 1), {
            epTable,
            offense: { ...home, coach: coach(gm) },
            rng: createRng(BigInt(i), 'gm'),
          }),
        ),
      );
    assert.ok(calls(100).every((c) => c === 'GO'));
    const punts = calls(0).filter((c) => c !== 'GO').length / 600;
    assert.ok(Math.abs(punts - A.cautiousBase) < 0.05, `${punts}`);
  });
});

describe('two-point tries (docs/03 §11.5)', () => {
  it('in the 4th quarter by the margin after the touchdown; a kick otherwise', () => {
    const pat = (margin: number, period = 4): GameState => ({
      ...base,
      phase: 'PAT',
      period,
      score: { HOME: 20 + margin, AWAY: 20 },
    });
    for (const m of A.twoPointMargins) assert.ok(twoPointGo(pat(m), sure, balance), `${m}`);
    assert.ok(!twoPointGo(pat(3), sure, balance));
    assert.ok(!twoPointGo(pat(-2, 2), sure, balance), 'not before the 4th');
  });
});

describe('tempo and the clock (docs/03 §11.5)', () => {
  it('two-minute: hurry; four-minute: milk; otherwise the plan', () => {
    assert.equal(chooseTempo(at(30, 10, { down: 1, period: 2, clock: 100 }), sure), 'HURRY');
    assert.equal(
      chooseTempo(
        at(30, 10, { down: 1, period: 4, clock: 200, score: { HOME: 7, AWAY: 0 } }),
        sure,
      ),
      'MILK',
    );
    assert.equal(chooseTempo(at(30, 10, { down: 1 }), sure), 'NORMAL');
    assert.equal(chooseTempo(at(30, 10, { down: 1 }), plan({ tempo: 'HURRY' })), 'HURRY');
    assert.equal(chooseTempo(at(30, 10, { down: 1 }), plan({ tempo: 'SLOW' })), 'MILK');
  });

  it('kneels when the lead and the clock allow it', () => {
    const lead = {
      period: 4,
      score: { HOME: 7, AWAY: 0 },
      down: 1 as const,
      clockStatus: 'RUNNING' as const,
    };
    assert.ok(
      canKneelOut(at(30, 10, { ...lead, clock: 100, timeouts: { HOME: 0, AWAY: 0 } }), balance),
    );
    assert.ok(
      !canKneelOut(at(30, 10, { ...lead, clock: 100, timeouts: { HOME: 0, AWAY: 3 } }), balance),
    );
    assert.ok(
      !canKneelOut(at(30, 10, { ...lead, clock: 400, timeouts: { HOME: 0, AWAY: 0 } }), balance),
    );
    assert.equal(
      callKind(input(at(30, 10, { ...lead, clock: 100, timeouts: { HOME: 0, AWAY: 0 } }))),
      'KNEEL',
    );
  });

  it('spikes with the clock running, no timeouts and spikeSeconds or less in a hurry', () => {
    const drill = at(40, 10, {
      down: 2,
      period: 4,
      clock: 30,
      clockStatus: 'RUNNING',
      score: { HOME: 0, AWAY: 3 },
      timeouts: { HOME: 0, AWAY: 2 },
    });
    assert.equal(callKind(input(drill)), 'SPIKE');
  });

  it('last seconds: a field goal in range, else a Hail Mary from beyond hailMaryFrom', () => {
    const end = { down: 2 as const, period: 2, clock: 5, clockStatus: 'STOPPED' as const };
    assert.equal(callKind(input(at(75, 10, end))), 'FIELD_GOAL');
    assert.equal(callKind(input(at(58, 10, end))), 'HAIL_MARY');
    assert.equal(callKind(input(at(30, 10, end))), 'SNAP');
  });

  it('timeouts: the defense stops a running clock late when behind or tied; the offense in its drill', () => {
    const late = at(40, 10, {
      down: 1,
      period: 4,
      clock: 140,
      clockStatus: 'RUNNING',
      score: { HOME: 7, AWAY: 3 },
    });
    assert.equal(timeoutCall(late, balance), 'AWAY', 'the defense is behind');
    assert.equal(timeoutCall({ ...late, timeouts: { HOME: 3, AWAY: 0 } }, balance), null);
    assert.equal(timeoutCall({ ...late, clockStatus: 'STOPPED' }, balance), null);
    const drill = at(40, 10, { down: 1, period: 2, clock: 90, clockStatus: 'RUNNING' });
    assert.equal(timeoutCall(drill, balance), 'HOME', 'the offense saves time');
    assert.equal(
      timeoutCall(at(40, 10, { down: 1, period: 1, clock: 90, clockStatus: 'RUNNING' }), balance),
      null,
    );
  });
});

describe('kickoffs (docs/03 §8.1, §8.5)', () => {
  it('onside only late in the 4th and behind by at most two scores', () => {
    const ko = (over: Partial<GameState>) =>
      callKind(input({ ...base, phase: 'KICKOFF', ...over }));
    assert.equal(ko({ period: 4, clock: 120, score: { HOME: 10, AWAY: 17 } }), 'ONSIDE_KICK');
    assert.equal(ko({ period: 4, clock: 120, score: { HOME: 0, AWAY: 21 } }), 'KICKOFF');
    assert.equal(ko({ period: 4, clock: 600, score: { HOME: 10, AWAY: 17 } }), 'KICKOFF');
    assert.equal(ko({ period: 3, clock: 120, score: { HOME: 10, AWAY: 17 } }), 'KICKOFF');
  });

  it('deep kicks deepKickBase of the time, more with a strong leg', () => {
    const share = (team: TeamSnapshot) =>
      Array.from({ length: 2000 }, (_, i) =>
        kickoffStrategy(team, balance, createRng(BigInt(i), 'k')),
      ).filter((s) => s === 'DEEP').length / 2000;
    assert.ok(Math.abs(share(home) - A.deepKickBase) < 0.03);
    const leg: TeamSnapshot = {
      ...home,
      players: home.players.map((p) =>
        p.position === 'K' ? { ...p, attrs: { ...p.attrs, KPW: 95 } } : p,
      ),
    };
    assert.ok(share(leg) > share(home) + 0.15);
  });
});
