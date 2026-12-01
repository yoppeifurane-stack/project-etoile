/**
 * Play-action: the run-fake bite (docs/03 §6.10.1, T1-11).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DefSlot } from '@etoile/content';
import {
  FactorLog,
  createRng,
  defenseSlots,
  initialState,
  isRunSuccess,
  lineup,
  offenseSlots,
  playActionBites,
  resolveCoverage,
  resolvePass,
  runSetupRate,
  dmath,
  standardTeam,
  type BiteInput,
  type GameState,
  type PassInput,
  type PlayerSnapshot,
} from '../../src/index.ts';
import { formulaContent } from '../support/content.ts';

const { pack, balance, rules } = formulaContent();
const play = (id: string) => pack.offPlays.find((p) => p.id === id)!;
const call = (id: string) => pack.defCalls.find((c) => c.id === id)!;
const home = standardTeam('HOME');
const away = standardTeam('AWAY');
const front = (callId: string) => pack.fronts.find((f) => f.id === call(callId).front)!;
const defense = (callId: string) => lineup(away, defenseSlots(front(callId)));
const qb = lineup(
  home,
  offenseSlots(
    pack.formations.find((f) => f.id === 'PISTOL')!,
    '11',
  ),
).QB!;
const P = balance.pa;

function bites(callId: string, seed: bigint, over: Partial<BiteInput> = {}) {
  return playActionBites({
    balance,
    rng: createRng(seed, 'pa-test'),
    situation: { offenseHome: false, clutch: false, neutral: true },
    mods: [],
    qb,
    defense: defense(callId),
    call: call(callId),
    downDistance: '1_10',
    runSetup: P.runSetupCenter,
    ...over,
  });
}

describe('run success and the run setup (docs/03 §6.10.1)', () => {
  it('a run succeeds with 40% of the distance on 1st, 60% on 2nd, the line to gain after', () => {
    assert.ok(isRunSuccess({ down: 1, distance: 10, yards: 4, firstDown: false }));
    assert.ok(!isRunSuccess({ down: 1, distance: 10, yards: 3, firstDown: false }));
    assert.ok(isRunSuccess({ down: 2, distance: 10, yards: 6, firstDown: false }));
    assert.ok(!isRunSuccess({ down: 2, distance: 10, yards: 5, firstDown: false }));
    assert.ok(!isRunSuccess({ down: 3, distance: 2, yards: 1, firstDown: false }));
    assert.ok(isRunSuccess({ down: 3, distance: 2, yards: 2, firstDown: true }));
    assert.ok(isRunSuccess({ down: 4, distance: 1, yards: 1, firstDown: true }));
  });

  it('this game’s run success rate, pulled to the center by runSetupPrior pseudo-runs', () => {
    assert.equal(runSetupRate([], balance), P.runSetupCenter);
    const good = { down: 1, distance: 10, yards: 8, firstDown: false };
    const bad = { down: 1, distance: 10, yards: 1, firstDown: false };
    const runs = [good, good, good, bad];
    const want = (3 + P.runSetupPrior * P.runSetupCenter) / (4 + P.runSetupPrior);
    assert.ok(Math.abs(runSetupRate(runs, balance) - want) < 1e-12);
  });
});

describe('the bite (docs/03 §6.10.1)', () => {
  it('only linebackers and safeties who do not rush take the fake, in slot order', () => {
    const log = new FactorLog();
    bites('NICKEL_C3', 1n, { flog: log });
    const checks = log.entries.filter((e) => e.check === 'playActionBite');
    const d = defense('NICKEL_C3');
    const c = call('NICKEL_C3');
    const want = (Object.keys(d) as DefSlot[]).filter(
      (s) => c.assignments[s]?.role !== 'RUSH' && ['OLB', 'ILB', 'S'].includes(d[s]!.position),
    );
    assert.ok(want.length >= 3, 'a nickel zone call has linebackers and safeties in coverage');
    assert.equal(checks.length, want.length);
  });

  it('logit = biteBase + k_fake (PAC − PRC) + k_runSetup (setup − center) + situation', () => {
    for (const [dd, sit] of [
      ['1_10', P.goodSituation],
      ['2_SHORT', P.goodSituation],
      ['3_LONG', P.badSituation],
    ] as const) {
      const log = new FactorLog();
      bites('NICKEL_C3', 2n, { flog: log, downDistance: dd, runSetup: 0.6 });
      const e = log.entries.find((x) => x.check === 'playActionBite')!;
      // Standard roster: every attribute 70, so PAC − PRC = 0.
      const want = dmath.sigmoid(P.biteBase + P.k_runSetup * (0.6 - P.runSetupCenter) + sit);
      assert.ok(Math.abs(e.value - want) < 1e-12, dd);
      assert.deepEqual(
        e.factors.map((f) => f.key),
        ['playActionBite.fake', 'playActionBite.runSetup', 'playActionBite.situation'],
      );
    }
  });

  it('the better the fake and the run game, the more defenders bite', () => {
    const rate = (over: Partial<BiteInput>) => {
      let n = 0;
      for (let i = 0; i < 600; i++) n += bites('NICKEL_C3', BigInt(i), over).length;
      return n;
    };
    const better: PlayerSnapshot = { ...qb, attrs: { ...qb.attrs, PAC: 95 } };
    assert.ok(rate({ runSetup: 0.7 }) > rate({ runSetup: 0.2 }) * 1.2);
    assert.ok(rate({ qb: better }) > rate({}) * 1.1);
    assert.ok(rate({ downDistance: '1_10' }) > rate({ downDistance: '3_LONG' }));
  });
});

describe('what a bite does to the coverage (docs/03 §6.10.1)', () => {
  const formation = pack.formations.find((f) => f.id === 'PISTOL')!;
  const cov = (playId: string, callId: string, bitten: readonly DefSlot[]) =>
    resolveCoverage({
      balance,
      rng: createRng(7n, 'pa-cov'),
      situation: { offenseHome: false, clutch: false, neutral: true },
      mods: [],
      offense: lineup(home, offenseSlots(formation, '11')),
      defense: defense(callId),
      alignment: formation.variants['11']!,
      play: play(playId),
      call: call(callId),
      roles: pack.roles,
      routes: pack.routes,
      bitten,
    });

  it('zone: the bitten defender’s cells behind him open (separation only goes up)', () => {
    const c = call('NICKEL_C3');
    const d = defense('NICKEL_C3');
    const under = (Object.keys(d) as DefSlot[]).filter(
      (s) => c.assignments[s]?.role !== 'RUSH' && ['OLB', 'ILB', 'S'].includes(d[s]!.position),
    );
    const before = cov('PISTOL_PA', 'NICKEL_C3', []);
    const after = cov('PISTOL_PA', 'NICKEL_C3', under);
    let up = 0;
    for (const r of after.runs) {
      const b = before.runs.find((x) => x.slot === r.slot)!;
      assert.ok(r.sepReady >= b.sepReady - 1e-12, r.slot);
      if (r.sepReady > b.sepReady + 1e-9) up++;
    }
    assert.ok(up > 0, 'some route behind the linebackers opens');
  });

  it('man: the receiver of a bitten man defender gains pa.manSepBonus', () => {
    const c = call('NICKEL_C1_ROBBER');
    const before = cov('PISTOL_PA', 'NICKEL_C1_ROBBER', []);
    const manOnRunner = (Object.keys(c.assignments) as DefSlot[]).filter(
      (s) => c.assignments[s]?.role === 'MAN',
    );
    const after = cov('PISTOL_PA', 'NICKEL_C1_ROBBER', manOnRunner);
    for (const r of after.runs) {
      const b = before.runs.find((x) => x.slot === r.slot)!;
      if (r.coverage !== 'MAN') continue;
      assert.ok(Math.abs(r.sepReady - b.sepReady - P.manSepBonus) < 1e-12, r.slot);
    }
  });
});

describe('play-action in a pass play (docs/03 §6.10.1, §6.11)', () => {
  const state: GameState = {
    ...initialState(rules, 'AWAY'),
    phase: 'SCRIMMAGE',
    possession: 'HOME',
    ballOn10: 250,
    down: 1,
    distance10: 100,
  };
  const yards = (playId: string, callId: string, over: Partial<PassInput>, n = 2500) => {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const r = resolvePass({
        offenseTeam: home,
        defenseTeam: away,
        play: play(playId),
        call: call(callId),
        content: pack,
        state,
        balance,
        rng: createRng(BigInt(i), 'pa-pass'),
        situation: { offenseHome: false, clutch: false, neutral: true },
        ...over,
      });
      sum += r.yards;
    }
    return sum / n;
  };

  it('the more the run works, the more play-action gains (over several plays and coverages)', () => {
    let cold = 0;
    let hot = 0;
    for (const playId of ['PISTOL_PA', 'SB12_PA_DEEP', 'I_FORM_PA_POST'])
      for (const callId of ['NICKEL_C2', 'NICKEL_C3', 'NICKEL_C1_ROBBER']) {
        cold += yards(playId, callId, { runSetup: 0.2 }, 1500) / 9;
        hot += yards(playId, callId, { runSetup: 0.7 }, 1500) / 9;
      }
    assert.ok(hot > cold + 0.15, `${cold.toFixed(2)} → ${hot.toFixed(2)}`);
  });

  it('a play that is not play-action draws no bite at all', () => {
    const log = new FactorLog();
    resolvePass({
      offenseTeam: home,
      defenseTeam: away,
      play: play('SG_DIG'),
      call: call('NICKEL_C3'),
      content: pack,
      state,
      balance,
      rng: createRng(1n, 'pa-pass'),
      situation: { offenseHome: false, clutch: false, neutral: true },
      flog: log,
    });
    assert.ok(!log.entries.some((e) => e.check === 'playActionBite'));
  });
});
