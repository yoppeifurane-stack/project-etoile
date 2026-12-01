/**
 * Man coverage: matching defenders to receivers, the release at the line, separation when the
 * route is ready, and how it changes over time (docs/03 §6.1, §6.3, §6.4).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BalanceSchema,
  DefCallSchema,
  FormationSchema,
  OffPlaySchema,
  RoutesFileSchema,
  type BalanceConfig,
  type Route,
} from '@etoile/content';
import { noSpread } from '../support/content.ts';
import {
  FactorLog,
  createRng,
  hasRub,
  dmath,
  manSeparation,
  matchMan,
  releaseCheck,
  routeRunners,
  separationAt,
  standardTeam,
  uncoveredRun,
  type ActiveModifier,
  type ManSepInput,
  type PlayerSnapshot,
} from '../../src/index.ts';

const read = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/${file}`, import.meta.url), 'utf8'));
const balance: BalanceConfig = noSpread(BalanceSchema.parse(read('balance.json')));
const routes = RoutesFileSchema.parse(read('routes.json')).routes;
const route = (id: string): Route => routes.find((r) => r.id === id)!;
const play = (id: string) => OffPlaySchema.parse(read(`plays/offense/${id}.json`));
const call = (id: string) => DefCallSchema.parse(read(`plays/defense/${id}.json`));
const alignment = (playId: string) => {
  const p = play(playId);
  return FormationSchema.parse(read(`formations/${p.formation}.json`)).variants[p.personnel]!;
};
const match = (playId: string, callId: string) =>
  matchMan({ alignment: alignment(playId), play: play(playId), call: call(callId) });

const wr = standardTeam('HOME').players.find((p) => p.id === 'HOME-WR1')!;
const cb = standardTeam('AWAY').players.find((p) => p.id === 'AWAY-CB1')!;
const with_ = (p: PlayerSnapshot, attrs: Partial<PlayerSnapshot['attrs']>): PlayerSnapshot => ({
  ...p,
  attrs: { ...p.attrs, ...attrs },
});
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const close = (a: number, b: number, tol: number, what = '') =>
  assert.ok(Math.abs(a - b) <= tol, `${what} ${a} vs ${b}`);

function input(over: Partial<ManSepInput> = {}, seed = 1n): ManSepInput {
  return {
    receiver: wr,
    receiverSlot: 'X',
    defender: cb,
    defenderSlot: 'CB1',
    route: route('CURL'),
    press: false,
    rub: false,
    balance,
    rng: createRng(seed, 'man-test'),
    situation: { offenseHome: false, clutch: false },
    mods: [],
    ...over,
  };
}

/** Mean separation at the ready time over many seeds. */
const avgSep = (over: Partial<ManSepInput>, n = 4000) =>
  mean(Array.from({ length: n }, (_, i) => manSeparation(input(over, BigInt(i))).sepReady));

describe('who runs a route', () => {
  it('check-release backs run only when there is no blitz', () => {
    assert.deepEqual(routeRunners(play('SG_DBL_SMASH'), call('NICKEL_C3')), [
      'RB',
      'X',
      'Z',
      'SL',
      'Y',
    ]);
    assert.deepEqual(routeRunners(play('SG_DBL_SMASH'), call('NICKEL_C0_BLITZ')), [
      'X',
      'Z',
      'SL',
      'Y',
    ]);
  });
});

describe('rub concepts', () => {
  it('mesh (two drags) is a rub concept; smash is not', () => {
    assert.equal(hasRub(play('SG_MESH'), routes), true);
    assert.equal(hasRub(play('SG_DBL_SMASH'), routes), false);
    assert.equal(hasRub(play('EMPTY_DIG_DRAG'), routes), true);
  });
});

describe('matching man defenders to receivers', () => {
  it('outside, tight end and backs by alignment; backs who block are not covered', () => {
    const m = match('I_FORM_PA_POST', 'BASE43_C1_BLITZ');
    assert.deepEqual(
      m.pairs.map((p) => [p.defender, p.receiver]),
      [
        ['CB1', 'X'],
        ['CB2', 'Z'],
        ['SS', 'Y'],
      ],
    );
    assert.deepEqual(m.uncovered, []);
    assert.deepEqual(m.spare, ['OLB_L', 'OLB_R']);
  });

  it('leftover defenders take leftover receivers', () => {
    const m = match('SG_DBL_SMASH', 'BASE43_C1_BLITZ');
    assert.deepEqual(
      m.pairs.map((p) => [p.defender, p.receiver]),
      [
        ['CB1', 'X'],
        ['CB2', 'Z'],
        ['SS', 'Y'],
        ['OLB_L', 'SL'],
      ],
    );
    assert.deepEqual(m.spare, ['OLB_R']);
  });

  it('trips: two receivers in one column are each covered once', () => {
    const m = match('TRIPS_FLOOD', 'NICKEL_C1_ROBBER');
    const by = Object.fromEntries(m.pairs.map((p) => [p.defender, p.receiver]));
    assert.deepEqual(by, { CB1: 'X', CB2: 'Z', ILB_R: 'RB', CB3: 'SR', ILB_L: 'Y' });
    assert.deepEqual(m.uncovered, []);
  });

  it('not enough defenders leaves a receiver uncovered', () => {
    const m = match('EMPTY_FOUR_VERTS', 'GL_C0_ALL_OUT');
    assert.deepEqual(m.uncovered, ['S3']);
    assert.equal(new Set(m.pairs.map((p) => p.receiver)).size, m.pairs.length);
  });

  it('press comes from the defensive call', () => {
    const m = match('I_FORM_PA_POST', 'BASE43_C1_BLITZ');
    assert.deepEqual(
      m.pairs.map((p) => [p.defender, p.press]),
      [
        ['CB1', true],
        ['CB2', true],
        ['SS', false],
      ],
    );
    assert.ok(match('TRIPS_FLOOD', 'NICKEL_C1_ROBBER').pairs.every((p) => !p.press));
  });
});

describe('release at the line (§6.3)', () => {
  const ctx = (seed: bigint) => ({
    balance,
    rng: createRng(seed, 'release'),
    situation: { offenseHome: false, clutch: false },
    mods: [],
  });

  it('wins with probability sigmoid(base + k*(RLS - PRS))', () => {
    close(
      releaseCheck(wr, 'X', cb, 'CB1', ctx(1n)).prob.value,
      dmath.sigmoid(balance.release.base),
      1e-12,
    );
    const good = with_(wr, { RLS: 80 });
    close(
      releaseCheck(good, 'X', cb, 'CB1', ctx(1n)).prob.value,
      dmath.sigmoid(balance.release.base + balance.release.k * 10),
      1e-12,
    );
    const wins = Array.from(
      { length: 4000 },
      (_, i) => releaseCheck(wr, 'X', cb, 'CB1', ctx(BigInt(i))).win,
    ).filter(Boolean).length;
    close(wins / 4000, dmath.sigmoid(balance.release.base), 0.025, 'win rate');
  });

  it('a win adds separation; a loss costs separation and delays the route', () => {
    const runs = Array.from({ length: 4000 }, (_, i) =>
      manSeparation(input({ press: true }, BigInt(i))),
    );
    const ready = route('CURL').readyTime;
    for (const r of runs) {
      assert.ok(r.release === 'WIN' || r.release === 'LOSS');
      close(r.readyTime, r.release === 'WIN' ? ready : ready + balance.release.lossDelay, 1e-12);
    }
    const win = mean(runs.filter((r) => r.release === 'WIN').map((r) => r.sepReady));
    const loss = mean(runs.filter((r) => r.release === 'LOSS').map((r) => r.sepReady));
    close(win - loss, balance.release.winBonus + balance.release.lossPenalty, 0.08, 'win - loss');
  });

  it('off coverage: no release check, short routes get the cushion', () => {
    assert.equal(manSeparation(input()).release, null);
    close(
      avgSep({ route: route('SLANT') }),
      route('SLANT').baseMan! + balance.release.offCushionShort,
      0.03,
      'slant',
    );
    close(avgSep({ route: route('CURL') }), route('CURL').baseMan!, 0.03, 'curl');
  });

  it('is recorded as a probability', () => {
    const log = new FactorLog();
    manSeparation(input({ press: true, flog: log }));
    assert.deepEqual(
      log.entries.map((e) => e.check),
      ['release'],
    );
    assert.deepEqual(
      log.entries[0]!.factors.map((f) => f.key),
      ['release.matchup'],
    );
  });
});

describe('separation when the route is ready (§6.4)', () => {
  it('route running against man coverage: 0.07 yd per point', () => {
    close(avgSep({ receiver: with_(wr, { MRR: 90 }) }) - avgSep({}), balance.man.k_rr * 20, 0.03);
    close(avgSep({ defender: with_(cb, { MCV: 90 }) }) - avgSep({}), -balance.man.k_rr * 20, 0.03);
  });

  it('deep routes use speed, the others quickness', () => {
    const fast = with_(wr, { SPD: 90 });
    close(
      avgSep({ route: route('GO'), receiver: fast }) - avgSep({ route: route('GO') }),
      balance.man.k_spd * 20,
      0.03,
    );
    close(avgSep({ route: route('CURL'), receiver: fast }) - avgSep({}), 0, 0.03);
    const quick = with_(wr, { ACC: 90, AGI: 90 });
    close(avgSep({ receiver: quick }) - avgSep({}), balance.man.k_quick * 20, 0.03);
  });

  it('a rub (mesh) adds the bonus only on rub routes of a rub concept', () => {
    const drag = route('DRAG');
    close(avgSep({ route: drag, rub: true }) - avgSep({ route: drag }), balance.man.rubBonus, 1e-9);
    close(
      avgSep({ route: route('SLANT'), rub: true }) - avgSep({ route: route('SLANT') }),
      0,
      1e-9,
    );
  });

  it('deep help and robber help subtract on deep and intermediate routes', () => {
    const deep = { kind: 'DEEP' as const, resp: 1, zoneQuality: 0.8 };
    const robber = { kind: 'ROBBER' as const, resp: 0.5, zoneQuality: 0.9 };
    close(
      avgSep({ route: route('GO'), help: deep }) - avgSep({ route: route('GO') }),
      -balance.man.deepHelp * 0.8,
      1e-9,
    );
    close(
      avgSep({ route: route('CURL'), help: robber }) - avgSep({}),
      -balance.man.robberHelp * 0.45,
      1e-9,
    );
    close(avgSep({ route: route('CURL'), help: deep }) - avgSep({}), 0, 1e-9);
    close(avgSep({ route: route('GO'), help: robber }) - avgSep({ route: route('GO') }), 0, 1e-9);
  });

  it('abilities: ADD_SEP from the receiver and from the defender', () => {
    const mods: ActiveModifier[] = [
      {
        playerId: wr.id,
        abilityId: 'WR_ROUTE_TECH',
        hook: 'ROUTE_SEP',
        modifier: { op: 'ADD_SEP', value: 0.6 },
      },
      {
        playerId: cb.id,
        abilityId: 'CB_SHUTDOWN',
        hook: 'ROUTE_SEP',
        modifier: { op: 'ADD_SEP', value: -0.4 },
      },
      {
        playerId: 'HOME-WR2',
        abilityId: 'OTHER',
        hook: 'ROUTE_SEP',
        modifier: { op: 'ADD_SEP', value: 5 },
      },
    ];
    close(
      manSeparation(input({ mods }, 3n)).sepReady - manSeparation(input({}, 3n)).sepReady,
      0.2,
      1e-9,
    );
  });

  it('spreads with sep.sigma', () => {
    const xs = Array.from({ length: 4000 }, (_, i) => manSeparation(input({}, BigInt(i))).sepReady);
    const m = mean(xs);
    const sd = Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
    close(sd, balance.sep.sigma, 0.03, 'sd');
  });

  it('screens are not separation routes', () => {
    assert.throws(() => manSeparation(input({ route: route('BUBBLE') })), /SCREEN/);
  });
});

describe('separation over time (§6.4)', () => {
  it('short and intermediate routes close at sep.driftShortMan per second', () => {
    const run = manSeparation(input({}, 4n));
    close(separationAt(run, run.readyTime + 1), run.sepReady + balance.sep.driftShortMan, 1e-12);
    close(separationAt(run, run.readyTime - 0.5), run.sepReady, 1e-12, 'before ready');
  });

  it('deep routes drift by the speed difference, capped at sep.driftDeepCap', () => {
    const fast = with_(wr, { SPD: 90 });
    const run = manSeparation(input({ route: route('GO'), receiver: fast }, 4n));
    close(run.drift, balance.sep.driftDeepK * 20, 1e-12);
    close(separationAt(run, run.readyTime + 1), run.sepReady + 1.0, 1e-12);
    close(separationAt(run, run.readyTime + 5), run.sepReady + balance.sep.driftDeepCap, 1e-12);
    const even = manSeparation(input({ route: route('GO') }, 4n));
    close(separationAt(even, even.readyTime + 3), even.sepReady, 1e-12);
  });

  it('an uncovered receiver is wide open', () => {
    const run = uncoveredRun(wr, route('SLANT'), balance);
    assert.equal(run.sepReady, balance.man.uncovered);
    assert.equal(separationAt(run, 5), balance.man.uncovered);
    assert.equal(run.defenderId, null);
  });
});

describe('reproducibility', () => {
  it('same seed, same result; recording does not change the draws', () => {
    assert.deepEqual(
      manSeparation(input({ press: true }, 9n)),
      manSeparation(input({ press: true }, 9n)),
    );
    assert.deepEqual(
      manSeparation(input({ press: true, flog: new FactorLog() }, 9n)),
      manSeparation(input({ press: true }, 9n)),
    );
  });
});
