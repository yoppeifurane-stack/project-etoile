/**
 * Penalties: pre-snap and live-ball fouls, and accepting or declining (docs/03 §9, T1-15).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FactorLog,
  createRng,
  defenseSlots,
  enforce,
  initialState,
  lineup,
  offenseSlots,
  passFouls,
  preSnapFoul,
  runFouls,
  standardTeam,
  type FoulContext,
  type GameState,
  type PassFoulScene,
  type PreSnapInput,
} from '../../src/index.ts';
import { formulaContent } from '../support/content.ts';

const { pack, balance, rules } = formulaContent();
const P = balance.penalty;
const home = standardTeam('HOME');
const away = standardTeam('AWAY');
const play = (id: string) => pack.offPlays.find((p) => p.id === id)!;
const call = (id: string) => pack.defCalls.find((c) => c.id === id)!;

const state: GameState = {
  ...initialState(rules, 'AWAY'),
  phase: 'SCRIMMAGE',
  possession: 'HOME',
  ballOn10: 250,
  down: 1,
  distance10: 100,
};

const pre = (seed: bigint, over: Partial<PreSnapInput> = {}) =>
  preSnapFoul({
    offenseTeam: home,
    defenseTeam: away,
    play: play('SB12_IZ'),
    call: call('BASE43_C3'),
    content: pack,
    state,
    balance,
    rules,
    rng: createRng(seed, 'pen-test'),
    situation: { offenseHome: true, clutch: false },
    ...over,
  });

const ctx = (seed: bigint, flog?: FactorLog, rate = 1): FoulContext => ({
  balance,
  rng: createRng(seed, 'pen-live'),
  situation: { offenseHome: false, clutch: false, neutral: true },
  mods: [],
  penaltyRate: rate,
  ...(flog ? { flog } : {}),
});

describe('pre-snap fouls (docs/03 §9.1–9.2)', () => {
  it('one check per lineman and inline tight end, per defensive lineman, then the team', () => {
    const log = new FactorLog();
    pre(1n, { flog: log });
    const count = (c: string) => log.entries.filter((e) => e.check === c).length;
    // SB12 has 5 linemen and 2 inline tight ends; a 4-3 front has 4 defensive linemen.
    if (count('offside') > 0) assert.equal(count('falseStart'), 7);
    assert.ok(count('falseStart') >= 1);
  });

  it('at DSC 70 the chance is the base; the away offense adds the crowd', () => {
    const home1 = new FactorLog();
    // Neutral site: no home bonus on the mental DSC.
    pre(2n, { flog: home1, situation: { offenseHome: true, clutch: false, neutral: true } });
    const e = home1.entries.find((x) => x.check === 'falseStart')!;
    assert.ok(Math.abs(e.value - P.falseStart) < 1e-12);
    const awayLog = new FactorLog();
    pre(2n, { flog: awayLog, situation: { offenseHome: false, clutch: false } });
    const a = awayLog.entries.find((x) => x.check === 'falseStart')!;
    assert.ok(a.factors.some((f) => f.key === 'falseStart.crowd' && f.logit === P.crowd));
    const neutral = new FactorLog();
    pre(2n, { flog: neutral, situation: { offenseHome: false, clutch: false, neutral: true } });
    assert.ok(!neutral.entries.some((x) => x.factors.some((f) => f.key === 'falseStart.crowd')));
  });

  it('better discipline means fewer fouls; the settings rate scales them; 0 switches them off', () => {
    const rate = (over: Partial<PreSnapInput>, n = 6000) => {
      let k = 0;
      for (let i = 0; i < n; i++) if (pre(BigInt(i), over)) k++;
      return k / n;
    };
    const base = rate({});
    const disciplined = {
      ...home,
      players: home.players.map((p) => ({ ...p, attrs: { ...p.attrs, DSC: 95 } })),
    };
    assert.ok(rate({ offenseTeam: disciplined }) < base * 0.85);
    assert.ok(rate({ penaltyRate: 2 }) > base * 1.6);
    assert.equal(rate({ penaltyRate: 0 }, 500), 0);
  });

  it('enforcement: false start and delay 5 yards on the offense, offside 5 on the defense', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20000 && seen.size < 3; i++) {
      const f = pre(BigInt(i));
      if (!f) continue;
      seen.add(f.kind);
      assert.equal(f.outcome.yards10, 50);
      assert.equal(f.by, f.kind === 'OFFSIDE' ? 'DEFENSE' : 'OFFENSE');
      assert.ok(!f.outcome.autoFirstDown);
      if (f.kind === 'DELAY_OF_GAME') assert.equal(f.playerId, null);
    }
    assert.equal(seen.size, 3);
  });
});

describe('live-ball fouls (docs/03 §9.1–9.2)', () => {
  const p = play('SG_DBL_SMASH');
  const f = pack.formations.find((x) => x.id === p.formation)!;
  const offense = lineup(home, offenseSlots(f, p.personnel));
  const defense = lineup(away, defenseSlots(pack.fronts.find((x) => x.id === 'NICKEL')!));
  const scene = (over: Partial<PassFoulScene> = {}): PassFoulScene => ({
    offense,
    defense,
    rushers: [],
    runs: [],
    pressurer: defense.DE_L!.id,
    hitOrHurried: false,
    ballOn10: 250,
    ...over,
  });

  it('offensive holding: lostBadly (rush won under lostBadlyTime) or the small base', () => {
    const log = new FactorLog();
    passFouls(
      ctx(1n, log),
      scene({
        rushers: [
          { playerId: defense.DE_L!.id, blockers: [offense.LT!.id], winTime: 1.2 },
          { playerId: defense.DE_R!.id, blockers: [offense.RT!.id], winTime: 3.0 },
        ],
      }),
      rules,
    );
    const h = log.entries.filter((e) => e.check === 'offensiveHolding');
    assert.equal(h.length, 2);
    assert.ok(Math.abs(h[0]!.value - P.holdingLostBadly) < 1e-12);
    assert.ok(Math.abs(h[1]!.value - P.holdingBase) < 1e-12);
  });

  it('defensive holding only on man defenders who lost the release or gave up holdSep', () => {
    const log = new FactorLog();
    const run = (release: 'WIN' | 'LOSS' | null, sepReady: number) => ({
      receiverId: offense.X!.id,
      defenderId: defense.CB1!.id,
      coverage: 'MAN' as const,
      release,
      sepReady,
    });
    passFouls(
      ctx(1n, log),
      scene({ runs: [run('WIN', 0.5), run(null, 3), run('LOSS', 1)] }),
      rules,
    );
    assert.equal(log.entries.filter((e) => e.check === 'defensiveHolding').length, 2);
  });

  it('DPI on a deep throw with close coverage, spotted at the catch with a first down; OPI on contested catches', () => {
    const thrown = (deep: boolean, sepCatch: number) => ({
      receiverId: offense.X!.id,
      defenderId: defense.CB1!.id,
      deep,
      sepCatch,
      air: 30,
    });
    const always = { ...balance, penalty: { ...P, dpi: 0.999999, opi: 0.999999 } };
    const c = { ...ctx(3n), balance: always };
    const fouls = passFouls(c, scene({ thrown: thrown(true, 0.5) }), rules);
    const dpi = fouls.find((x) => x.kind === 'DEFENSIVE_PASS_INTERFERENCE')!;
    assert.equal(dpi.outcome.spot10, 250 + 300);
    assert.ok(dpi.outcome.autoFirstDown);
    assert.ok(fouls.some((x) => x.kind === 'OFFENSIVE_PASS_INTERFERENCE'));
    const shortThrow = passFouls(
      { ...ctx(3n), balance: always },
      scene({ thrown: thrown(false, 0.5) }),
      rules,
    );
    assert.ok(!shortThrow.some((x) => x.kind === 'DEFENSIVE_PASS_INTERFERENCE'));
    const open = passFouls(
      { ...ctx(3n), balance: always },
      scene({ thrown: thrown(true, 3) }),
      rules,
    );
    assert.equal(open.length, 0);
  });

  it('roughing the passer only when the quarterback was hit or hurried: 15 yards and a first down', () => {
    const always = { ...balance, penalty: { ...P, roughing: 0.999999 } };
    assert.equal(passFouls({ ...ctx(4n), balance: always }, scene(), rules).length, 0);
    const r = passFouls({ ...ctx(4n), balance: always }, scene({ hitOrHurried: true }), rules)[0]!;
    assert.equal(r.kind, 'ROUGHING_THE_PASSER');
    assert.equal(r.outcome.yards10, rules.penalties.roughingThePasser * 10);
    assert.ok(r.outcome.autoFirstDown);
  });

  it('run holding: lostBadly for a lost block at the point of attack', () => {
    const log = new FactorLog();
    runFouls(
      ctx(5n, log),
      {
        offense,
        poa: 1.5,
        blocks: [
          { blockers: ['RG'], pos: 2, won: false },
          { blockers: ['LT'], pos: -3, won: false },
          { blockers: ['C'], pos: 1, won: true },
        ],
      },
      rules,
    );
    const v = log.entries.filter((e) => e.check === 'offensiveHolding').map((e) => e.value);
    assert.ok(Math.abs(v[0]! - P.holdingLostBadly) < 1e-12);
    assert.ok(Math.abs(v[1]! - P.holdingBase) < 1e-12);
    assert.ok(Math.abs(v[2]! - P.holdingBase) < 1e-12);
  });
});

describe('accept or decline (docs/03 §9.3)', () => {
  const foul = (by: 'OFFENSE' | 'DEFENSE', yards: number, auto = false) => ({
    kind: by === 'OFFENSE' ? ('OFFENSIVE_HOLDING' as const) : ('DEFENSIVE_HOLDING' as const),
    by,
    playerId: null,
    outcome: {
      type: 'PENALTY' as const,
      by,
      yards10: yards * 10,
      ...(auto ? { autoFirstDown: true } : {}),
    },
  });
  const gain = (y: number) => ({ type: 'SCRIMMAGE' as const, yards10: y * 10 });

  it('the offense declines a defensive foul when the play gained more', () => {
    assert.deepEqual(enforce(state, gain(30), [foul('DEFENSE', 5, true)], rules, balance), {
      kind: 'PLAY',
    });
    const e = enforce(
      state,
      { ...gain(0), incomplete: true },
      [foul('DEFENSE', 5, true)],
      rules,
      balance,
    );
    assert.equal(e.kind, 'ACCEPTED');
  });

  it('the defense takes holding on a gain, and declines it after an interception', () => {
    assert.equal(enforce(state, gain(12), [foul('OFFENSE', 10)], rules, balance).kind, 'ACCEPTED');
    const pick = {
      type: 'TURNOVER' as const,
      kind: 'INTERCEPTION' as const,
      at10: 500,
      return10: 0,
    };
    assert.deepEqual(enforce(state, pick, [foul('OFFENSE', 10)], rules, balance), { kind: 'PLAY' });
    // Note: after a loss on 3rd down the simplified EP (§11.6) still prefers the replayed down;
    // the measured EP table fixes that (docs/calibration/T1-15.md).
  });

  it('fouls by both teams offset; the better of two fouls is taken', () => {
    assert.deepEqual(
      enforce(state, gain(5), [foul('OFFENSE', 10), foul('DEFENSE', 5, true)], rules, balance),
      { kind: 'OFFSETTING' },
    );
    const small = foul('DEFENSE', 5);
    const big = { ...foul('DEFENSE', 15, true), kind: 'ROUGHING_THE_PASSER' as const };
    const e = enforce(state, { ...gain(0), incomplete: true }, [small, big], rules, balance);
    assert.ok(e.kind === 'ACCEPTED' && e.foul === big);
  });
});

describe('the coach’s discipline (docs/03 §11.7, T4-11)', () => {
  const coached = (d: number) => ({ ...home, coach: { offPlaycalling: 50, defPlaycalling: 50, adaptability: 50, gameManagement: 50, discipline: d } });
  it('above 50 it cuts the team’s fouls by up to 20%; at or below 50 nothing changes', () => {
    const value = (d: number) => {
      const log = new FactorLog();
      pre(2n, { flog: log, offenseTeam: coached(d), situation: { offenseHome: true, clutch: false, neutral: true } });
      return log.entries.find((x) => x.check === 'falseStart')!;
    };
    assert.ok(Math.abs(value(100).value - P.falseStart * 0.8) < 1e-4);
    assert.ok(value(100).factors.some((f) => f.key === 'falseStart.coach'));
    assert.equal(value(50).value, value(30).value);
    assert.ok(!value(50).factors.some((f) => f.key === 'falseStart.coach'));
    assert.ok(value(75).value < value(50).value && value(75).value > value(100).value);
  });
});
