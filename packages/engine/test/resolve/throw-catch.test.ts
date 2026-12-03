/**
 * Throw, catch decision tree, yards after the catch and the tackle chain (docs/03 §6.8, §6.9).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BalanceSchema, RoutesFileSchema, type BalanceConfig, type Route } from '@etoile/content';
import { noSpread } from '../support/content.ts';
import {
  FactorLog,
  airTime,
  airYards,
  ballQuality,
  ballSpeed,
  createRng,
  dmath,
  maxAir,
  resolveCatch,
  sepAtCatch,
  standardTeam,
  yacChain,
  type ActiveModifier,
  type CatchResult,
  type PlayerSnapshot,
} from '../../src/index.ts';

const read = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/${file}`, import.meta.url), 'utf8'));
const balance: BalanceConfig = noSpread(BalanceSchema.parse(read('balance.json')));
const routes = RoutesFileSchema.parse(read('routes.json')).routes;
const route = (id: string): Route => routes.find((r) => r.id === id)!;
const situation = { offenseHome: false, clutch: false, neutral: true };
const ctx = (seed = 1n, mods: ActiveModifier[] = []) => ({
  balance,
  rng: createRng(seed, 'tc'),
  situation,
  mods,
});
const close = (a: number, b: number, tol: number, what = '') =>
  assert.ok(Math.abs(a - b) <= tol, `${what} ${a} vs ${b}`);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

const home = standardTeam('HOME');
const away = standardTeam('AWAY');
const qb = home.players.find((p) => p.id === 'HOME-QB1')!;
const wr = home.players.find((p) => p.id === 'HOME-WR1')!;
const cb = away.players.find((p) => p.id === 'AWAY-CB1')!;
const lb = away.players.find((p) => p.id === 'AWAY-ILB1')!;
const s1 = away.players.find((p) => p.id === 'AWAY-S1')!;
const rated = (p: PlayerSnapshot, attrs: Partial<PlayerSnapshot['attrs']>): PlayerSnapshot => ({
  ...p,
  attrs: { ...p.attrs, ...attrs },
});

describe('range, speed, air time (§6.8.1)', () => {
  it('max air: 35 + 0.33 THP (70 → 58.1 yd); speed 17 + 0.12 THP', () => {
    close(maxAir(qb, ctx()), 58.1, 1e-9);
    close(maxAir(rated(qb, { THP: 90 }), ctx()), 64.7, 1e-9);
    close(ballSpeed(qb, ctx()), 25.4, 1e-9);
  });

  it('air yards: route depth plus noise; GO from 25 to 40 by separation', () => {
    const xs = Array.from({ length: 3000 }, (_, i) =>
      airYards(route('CURL'), 1, createRng(BigInt(i), 'a'), balance),
    );
    close(mean(xs), route('CURL').depth, 0.06);
    const go = (sep: number) =>
      mean(
        Array.from({ length: 3000 }, (_, i) =>
          airYards(route('GO'), sep, createRng(BigInt(i), 'a'), balance),
        ),
      );
    close(go(0), 25, 0.06);
    close(go(1.5), 32.5, 0.06);
    close(go(5), 40, 0.06);
  });

  it('air time: 0.25 + air / speed', () => {
    close(airTime(25.4, 25.4, balance), 1.25, 1e-12);
  });
});

describe('separation at the catch (§6.8.2)', () => {
  const base = { sepThrow: 2, airTime: 1, routeClass: 'SHORT' as const, onRun: false, balance };
  /** The calibration offset added to every catch (T1-10c). */
  const off = balance.sep.catchOffset;

  it('man: the separation keeps changing in the air', () => {
    close(
      sepAtCatch({ ...base, coverage: 'MAN', manChange: -0.4, closer: null, thp: 70 }),
      1.6 + off,
      1e-12,
    );
  });

  it('zone: the closest defender breaks on the ball (faster with PRC)', () => {
    close(
      sepAtCatch({ ...base, coverage: 'ZONE', manChange: 0, closer: 50, thp: 70 }),
      2 - 0.9 + off,
      1e-12,
    );
    close(
      sepAtCatch({ ...base, coverage: 'ZONE', manChange: 0, closer: 100, thp: 70 }),
      2 - 1.2 + off,
      1e-12,
    );
    close(
      sepAtCatch({ ...base, coverage: 'ZONE', manChange: 0, closer: null, thp: 70 }),
      2 + off,
      1e-12,
      'nobody near',
    );
  });

  it('a strong arm beats the window on intermediate and deep throws', () => {
    const inter = {
      ...base,
      routeClass: 'INTER' as const,
      coverage: 'MAN' as const,
      manChange: 0,
      closer: null,
    };
    close(sepAtCatch({ ...inter, thp: 90 }) - sepAtCatch({ ...inter, thp: 70 }), 0.2, 1e-12);
    close(
      sepAtCatch({ ...base, coverage: 'MAN', manChange: 0, closer: null, thp: 90 }),
      2 + off,
      1e-12,
      'not on short',
    );
  });

  it('on the run the coverage keeps breaking down', () => {
    close(
      sepAtCatch({ ...base, onRun: true, coverage: 'ZONE', manChange: 0, closer: 70, thp: 70 }),
      2 + balance.sep.driftScramble + off,
      1e-12,
    );
  });

  it('adds the calibration offset (sep.catchOffset) to every catch: man, zone and open', () => {
    const zero = { ...balance, sep: { ...balance.sep, catchOffset: 0 } };
    for (const coverage of ['MAN', 'ZONE', 'OPEN'] as const) {
      const input = { ...base, coverage, manChange: -0.2, closer: 60, thp: 75 };
      close(sepAtCatch(input) - sepAtCatch({ ...input, balance: zero }), off, 1e-12, coverage);
    }
  });
});

describe('ball quality (§6.8.3)', () => {
  const q = (over: Partial<Parameters<typeof ballQuality>[0]> = {}, n = 4000) =>
    mean(
      Array.from({ length: n }, (_, i) =>
        ballQuality({
          qb,
          receiver: wr,
          air: 5,
          hurried: false,
          onRun: false,
          ...ctx(BigInt(i)),
          ...over,
        }),
      ),
    );

  /** throw.qMeanBase (0.35 until T4-18). */
  const B = balance.throw.qMeanBase;
  it('mean qMeanBase + 0.012 (A - 70), sd 0.30', () => {
    close(q(), B, 0.015);
    close(q({ qb: rated(qb, { SAC: 90 }) }), B + 0.24, 0.015);
  });

  // No long-throw penalty, to see which accuracy attribute is used.
  const noLong = { ...balance, air: { ...balance.air, longThrowStart: 1000 } };

  it('uses SAC under 10 yards, MAC to 19, DAC from 20', () => {
    const acc = rated(qb, { SAC: 90 });
    close(q({ qb: acc, air: 15, balance: noLong }), B, 0.015, 'MAC used');
    close(q({ qb: rated(qb, { DAC: 90 }), air: 25, balance: noLong }), B + 0.24, 0.015);
  });

  it('hurried and on-the-run throws lose accuracy; so does air beyond air.longThrowStart', () => {
    close(q({ hurried: true }), B - 0.012 * 14 * (1 - 70 / 120), 0.015);
    close(q({ onRun: true }), B - 0.012 * 10 * (1 - 70 / 120), 0.015);
    const A = balance.air;
    const air = A.longThrowStart + 5;
    close(
      q({ air: A.longThrowStart }),
      q({ air: A.longThrowStart, balance: noLong }),
      1e-12,
      'no penalty at the start',
    );
    // Accuracy is MAC/DAC = 70 either way; only the penalty differs.
    close(
      q({ air }),
      q({ air, balance: noLong }) - 0.012 * A.longThrowPen * 5 * (1 - 70 / A.longThrowThpScale),
      1e-9,
      'gradual penalty per yard',
    );
  });

  it('chemistry: chemistryK × (chem − center) within ± accMax; none without a record (T2-15)', () => {
    const K = balance.chemistry;
    const at = (c: number) =>
      Math.max(-K.accMax, Math.min(K.accMax, balance.throw.chemistryK * (c - K.center)));
    close(q({ chemistry: 100 }), B + 0.012 * at(100), 0.015);
    close(q({ chemistry: 0 }), B + 0.012 * at(0), 0.015);
    close(q({ chemistry: K.center }), B, 0.015);
  });
});

describe('catch decision tree (§6.8.4)', () => {
  const outcomes = (
    q: number,
    sep: number,
    over: Partial<Parameters<typeof resolveCatch>[0]> = {},
    n = 6000,
  ) => {
    const count: Record<CatchResult, number> = {
      COMPLETE: 0,
      INCOMPLETE: 0,
      DROP: 0,
      PASS_DEFENSED: 0,
      INT: 0,
    };
    for (let i = 0; i < n; i++)
      count[
        resolveCatch({
          q,
          sepCatch: sep,
          receiver: wr,
          receiverSlot: 'X',
          defender: cb,
          defenderSlot: 'CB1',
          ...ctx(BigInt(i)),
          ...over,
        })
      ]++;
    return Object.fromEntries(Object.entries(count).map(([k, v]) => [k, v / n])) as Record<
      CatchResult,
      number
    >;
  };

  it('a wild throw: interception 0.06 + 0.10 × (1.5 − sep), else incomplete', () => {
    const r = outcomes(-0.5, 0.5);
    close(r.INT, 0.16, 0.015);
    close(r.INT + r.INCOMPLETE, 1, 1e-12);
    assert.equal(
      outcomes(-0.5, 0.5, { defender: null, defenderSlot: null }).INT,
      0,
      'nobody to intercept',
    );
  });

  it('an open receiver with a good ball: catch probability sigmoid(1.7)', () => {
    const r = outcomes(0.35, 3);
    close(r.COMPLETE, dmath.sigmoid(1.7), 0.015);
    close(r.DROP, 1 - dmath.sigmoid(1.7), 0.015, 'misses on a catchable ball are drops');
    assert.equal(r.PASS_DEFENSED + r.INT, 0);
  });

  it('a tight window brings the defender in: breakups and interceptions', () => {
    const tight = outcomes(0.35, 0.5);
    const pd = dmath.sigmoid(-0.6 + 1.1);
    close(tight.PASS_DEFENSED + tight.INT, pd, 0.02);
    close(
      tight.INT / (tight.PASS_DEFENSED + tight.INT),
      balance.pd.intBase + balance.pd.intK * 10,
      0.03,
    );
    const hawk = outcomes(0.35, 0.5, { defender: rated(cb, { BSK: 95 }) });
    assert.ok(hawk.INT > tight.INT + 0.02);
  });

  it('catching and contested catching ratings matter', () => {
    assert.ok(
      outcomes(0.35, 3, { receiver: rated(wr, { CTH: 90 }) }).COMPLETE >
        outcomes(0.35, 3).COMPLETE + 0.04,
    );
    const contested = (cit: number) =>
      outcomes(0.35, 0.8, { receiver: rated(wr, { CIT: cit }) }).COMPLETE;
    assert.ok(contested(95) > contested(50) + 0.08);
  });

  it('a poor ball that is not caught is incomplete, not a drop', () => {
    const r = outcomes(0.0, 3);
    assert.equal(r.DROP, 0);
  });

  it('records the checks; abilities add to them', () => {
    const log = new FactorLog();
    resolveCatch({
      q: 0.35,
      sepCatch: 0.5,
      receiver: wr,
      receiverSlot: 'X',
      defender: cb,
      defenderSlot: 'CB1',
      ...ctx(),
      flog: log,
    });
    assert.ok(log.entries.some((e) => e.check === 'passDefense'));
    const sure: ActiveModifier = {
      playerId: wr.id,
      abilityId: 'WR_SURE_HANDS',
      hook: 'CATCH',
      modifier: { op: 'ADD_LOGIT', check: 'catch', value: 0.6 },
    };
    assert.ok(outcomes(0.35, 3, { mods: [sure] }).COMPLETE > outcomes(0.35, 3).COMPLETE + 0.04);
  });
});

describe('yards after the catch and the tackle chain (§6.9)', () => {
  const chain = (over: Partial<Parameters<typeof yacChain>[0]> = {}, seed = 1n) =>
    yacChain({
      carrier: wr,
      carrierSlot: 'X',
      sepCatch: 1,
      q: 0.35,
      route: route('SLANT'),
      tacklers: [
        { player: cb, slot: 'CB1' },
        { player: lb, slot: 'MLB' },
        { player: s1, slot: 'FS' },
      ],
      ...ctx(seed),
      ...over,
    });
  const avg = (over: Partial<Parameters<typeof yacChain>[0]> = {}, n = 4000) =>
    mean(Array.from({ length: n }, (_, i) => chain(over, BigInt(i)).yards));

  it('more separation and a perfect ball mean more yards', () => {
    const floor = balance.yac.sepFloor;
    assert.ok(
      avg({ sepCatch: floor + 3 }) >
        avg({ sepCatch: floor }) + 0.7 * 3 * balance.yac.sepK * balance.yac.baseScale,
      'yac.sepK per yard above the floor',
    );
    close(avg({ sepCatch: floor - 2 }), avg({ sepCatch: floor }), 1e-9, 'nothing below the floor');
    assert.ok(avg({ q: 0.8 }) > avg({ q: 0.35 }) + 0.8 * balance.yac.perfectBonus * balance.yac.baseScale);
  });

  it('a catch short of the marker on a stick down: the defense rallies (T1-24b)', () => {
    const first = (over: Partial<Parameters<typeof yacChain>[0]>) =>
      Array.from({ length: 4000 }, (_, i) => chain(over, BigInt(i))).filter((r) => r.missed === 0)
        .length / 4000;
    close(
      first({ stickShort: true }),
      dmath.sigmoid(balance.tackle.base + balance.stick.tackleShort),
      0.02,
      'first tackle with the rally',
    );
    assert.ok(avg({ stickShort: true }) < avg({}), 'fewer yards after the catch');
    const flog = new FactorLog();
    chain({ stickShort: true, flog });
    assert.ok(flog.entries.some((e) => e.factors.some((f) => f.key === 'tackle.stick')));
  });

  it('the first tackler usually makes the tackle; misses add yards; all missed is a breakaway', () => {
    const rs = Array.from({ length: 4000 }, (_, i) => chain({}, BigInt(i)));
    close(
      rs.filter((r) => r.missed === 0).length / rs.length,
      dmath.sigmoid(balance.tackle.base),
      0.02,
      'first tackle',
    );
    const broke = rs.filter((r) => r.breakaway);
    assert.ok(broke.length > 0 && broke.every((r) => r.missed === 3 && r.tacklerId === null));
    assert.ok(mean(broke.map((r) => r.yards)) > 15);
    for (const r of rs) assert.equal(r.contacts.length, r.missed + (r.tacklerId ? 1 : 0));
  });

  it('yac.baseScale scales the yards before the tackle chain (T1-10c)', () => {
    const half = { ...balance, yac: { ...balance.yac, baseScale: 0.5, sd: 0.0001 } };
    const full = { ...balance, yac: { ...balance.yac, baseScale: 1, sd: 0.0001 } };
    const first = (b: BalanceConfig) =>
      chain({ tacklers: [], balance: b, rng: createRng(1n, 'x') }).yards;
    // With no tacklers: initial yards + breakaway (same draw); the initial part halves.
    const ref = chain({
      tacklers: [],
      balance: { ...full, yac: { ...full.yac, baseScale: 0 } },
      rng: createRng(1n, 'x'),
    }).yards;
    close(first(half) - ref, (first(full) - ref) / 2, 1e-3);
  });

  it('no tacklers means a breakaway', () => {
    const r = chain({ tacklers: [] });
    assert.ok(r.breakaway && r.missed === 0);
  });

  it('a strong elusive runner breaks more tackles', () => {
    const elusive = rated(wr, { ELU: 95, AGI: 95 });
    const rate = (c: PlayerSnapshot) =>
      Array.from({ length: 3000 }, (_, i) => chain({ carrier: c }, BigInt(i))).filter(
        (r) => r.missed > 0,
      ).length / 3000;
    assert.ok(rate(elusive) > rate(wr) + 0.1);
  });

  it('is reproducible and recording does not change the draws', () => {
    assert.deepEqual(chain({}, 9n), chain({}, 9n));
    assert.deepEqual(chain({ flog: new FactorLog() }, 9n), chain({}, 9n));
  });
});
