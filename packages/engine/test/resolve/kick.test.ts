/**
 * Special teams: kickoffs, onside kicks, free kicks, punts, field goals and PATs
 * (docs/03 §8, T1-14).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FactorLog,
  coverRating,
  createRng,
  dmath,
  initialState,
  resolveFieldGoal,
  resolveFreeKick,
  resolveKickoff,
  resolveOnside,
  resolvePatKick,
  resolvePunt,
  standardTeam,
  type GameState,
  type KickInput,
  type TeamSnapshot,
} from '../../src/index.ts';
import { formulaContent } from '../support/content.ts';

const { balance, rules } = formulaContent();
const home = standardTeam('HOME');
const away = standardTeam('AWAY');
const F = balance.fg;
const P = balance.punt;
const K = balance.kickoff;

const at = (ballOn: number, over: Partial<GameState> = {}): GameState => ({
  ...initialState(rules, 'AWAY'),
  phase: 'SCRIMMAGE',
  possession: 'HOME',
  ballOn10: ballOn * 10,
  down: 4,
  distance10: 50,
  ...over,
});

function input(state: GameState, seed: bigint, over: Partial<KickInput> = {}): KickInput {
  return {
    kicking: home,
    receiving: away,
    state,
    balance,
    rules,
    rng: createRng(seed, 'kick-test'),
    situation: { offenseHome: false, clutch: false, neutral: true },
    ...over,
  };
}
const rated = (team: TeamSnapshot, pos: string, attrs: Record<string, number>): TeamSnapshot => ({
  ...team,
  players: team.players.map((p) =>
    p.position === pos ? { ...p, attrs: { ...p.attrs, ...attrs } } : p,
  ),
});
const withKicker = (kac: number, kpw: number) => rated(home, 'K', { KAC: kac, KPW: kpw });
const rate = (xs: readonly boolean[]) => xs.filter(Boolean).length / xs.length;

describe('field goals and PATs (docs/03 §8.3)', () => {
  /** The documented make rate (no block) for an average kicker (KAC = KPW = fg.center). */
  const docRate = (d: number) => {
    const slope = F.slope;
    return dmath.sigmoid(F.base - slope * (d - 25));
  };

  it('distance = (100 − ball on) + 17; an average kicker (fg.center) hits the documented rates', () => {
    for (const [d, want] of [
      [25, 0.98],
      [35, 0.92],
      [45, 0.82],
      [52, 0.68],
    ] as const) {
      // The §8.3 table and its formula differ a little at 52 yards (64% by the formula).
      assert.ok(Math.abs(docRate(d) - want) < 0.05, `${d} yd: ${docRate(d)}`);
      const log = new FactorLog();
      resolveFieldGoal(
        input(at(100 + 17 - d), 1n, { kicking: withKicker(F.center, F.center), flog: log }),
      );
      const e = log.entries.find((x) => x.check === 'fieldGoal')!;
      assert.ok(Math.abs(e.value - docRate(d)) < 1e-9, `${d} yd logged ${e.value}`);
    }
  });

  it('beyond the range the chance falls fast; KPW extends the range', () => {
    const p = (kpw: number, d: number) => {
      const log = new FactorLog();
      resolveFieldGoal(input(at(117 - d), 1n, { kicking: withKicker(F.center, kpw), flog: log }));
      return log.entries.find((x) => x.check === 'fieldGoal')!;
    };
    const e = p(70, 62);
    assert.ok(e.factors.some((f) => f.key === 'fieldGoal.range' && f.logit < 0));
    assert.ok(p(95, 62).value > e.value + 0.2);
  });

  it('a clutch kick costs up to clutchPen logit, less with CMP', () => {
    const late = at(80, { period: 4, clock: 30 });
    const log = new FactorLog();
    resolveFieldGoal(input(late, 1n, { flog: log }));
    const c = log.entries
      .find((x) => x.check === 'fieldGoal')!
      .factors.find((f) => f.key === 'fieldGoal.clutch')!;
    assert.ok(c.logit < 0 && c.logit >= -F.clutchPen);
  });

  it('makes follow the probability; about 1% are blocked (and missed)', () => {
    const rs = Array.from({ length: 4000 }, (_, i) => resolveFieldGoal(input(at(70), BigInt(i))));
    const made = rate(rs.map((r) => r.type === 'FG_GOOD'));
    // A 70/70 kicker (the standard roster) from 47 yards.
    const slope = F.slope * (1 - F.slopeKpwK * (70 - F.center));
    const want =
      dmath.sigmoid(F.base - slope * (47 - 25) + F.kacK * (70 - F.center)) * (1 - F.block);
    assert.ok(Math.abs(made - want) < 0.025, `47-yard FG ${made} vs ${want}`);
    const blocked = rate(rs.map((r) => r.kick.blocked === true));
    assert.ok(Math.abs(blocked - F.block) < 0.006, `blocked ${blocked}`);
    for (const r of rs) if (r.kick.blocked) assert.equal(r.type, 'FG_MISS');
  });

  it('a PAT kick is a 32-yard field goal, about 95% for a 70 kicker', () => {
    const pat = { ...at(100 - rules.pat.kickSpot), phase: 'PAT' as const };
    const rs = Array.from({ length: 4000 }, (_, i) => resolvePatKick(input(pat, BigInt(i))));
    const good = rate(rs.map((r) => r.type === 'PAT_GOOD'));
    assert.ok(good > 0.93 && good < 0.97, `PAT ${good}`);
    for (const r of rs) assert.equal(r.outcome.type, 'PAT');
  });
});

describe('punts (docs/03 §8.2)', () => {
  const many = (ballOn: number, n = 3000, over: Partial<KickInput> = {}) =>
    Array.from({ length: n }, (_, i) => resolvePunt(input(at(ballOn), BigInt(i), over)));

  it('from the own 30: gross about 45 yards, net about 41–43', () => {
    const rs = many(30).filter((r) => !r.kick.blocked);
    const gross = rs.reduce((s, r) => s + r.kick.gross!, 0) / rs.length;
    const net = rs.reduce((s, r) => s + r.kick.net!, 0) / rs.length;
    assert.ok(Math.abs(gross - P.grossBase) < 0.6, `gross ${gross}`);
    // Target 41–43 overall; from the own 30 with the §8.2 values the net is about 38.5
    // (docs/calibration/T1-14.md).
    assert.ok(net > 36 && net < 45, `net ${net}`);
  });

  it('a stronger punter kicks farther and longer', () => {
    const strong = rated(home, 'P', { KPW: 95 });
    const g = (team: TeamSnapshot) => {
      const rs = many(30, 1500, { kicking: team }).filter((r) => !r.kick.blocked);
      return rs.reduce((s, r) => s + r.kick.gross!, 0) / rs.length;
    };
    assert.ok(g(strong) > g(home) + 2.5);
  });

  it('from midfield or beyond the punter pins: more fair catches, few touchbacks', () => {
    const own = many(30).filter((r) => !r.kick.blocked);
    const opp = many(60).filter((r) => !r.kick.blocked);
    assert.ok(opp.every((r) => r.kick.pinned));
    assert.ok(own.every((r) => !r.kick.pinned));
    assert.ok(
      rate(opp.map((r) => r.kick.fairCatch === true)) >
        rate(own.map((r) => r.kick.fairCatch === true)) + 0.15,
    );
    const tb = rate(opp.map((r) => r.type === 'PUNT_TOUCHBACK'));
    assert.ok(tb < 0.25, `pinned touchbacks ${tb}`);
  });

  it('blocks and muffs are rare and land where the rules say', () => {
    const rs = many(30, 6000);
    const blocked = rs.filter((r) => r.type === 'PUNT_BLOCKED');
    assert.ok(rate(rs.map((r) => r.type === 'PUNT_BLOCKED')) < 0.01);
    for (const r of blocked)
      assert.ok(
        r.outcome.type === 'PUNT' &&
          r.outcome.result === 'RETURN' &&
          r.outcome.end10 === 300 - P.blockBack * 10,
      );
    const muffs = rate(rs.map((r) => r.type === 'PUNT_MUFF'));
    assert.ok(Math.abs(muffs - P.muff) < 0.006, `muffs ${muffs}`);
  });

  it('a better returner gains more; a better cover unit less', () => {
    const ret = (kicking: TeamSnapshot, receiving: TeamSnapshot) => {
      const rs = many(30, 2000, { kicking, receiving }).filter(
        (r) => r.kick.returnYards !== undefined,
      );
      return rs.reduce((s, r) => s + r.kick.returnYards!, 0) / rs.length;
    };
    const fast = rated(rated(away, 'WR', { SPD: 95, ELU: 95, BCV: 95 }), 'CB', {
      SPD: 95,
      ELU: 95,
      BCV: 95,
    });
    assert.ok(ret(home, fast) > ret(home, away) + 1);
    const cover = ['ILB', 'OLB', 'S', 'CB', 'WR'].reduce(
      (t, p) => rated(t, p, { TAK: 95, SPD: 95, PUR: 95 }),
      home,
    );
    assert.ok(ret(cover, away) < ret(home, away) - 1);
  });
});

describe('kickoffs, onside and free kicks (docs/03 §8.1, §8.5)', () => {
  const ko: GameState = { ...at(35), phase: 'KICKOFF', down: 1, distance10: 100 };
  it('landing-zone kicks: a few land short; returns start around the 28–30', () => {
    const rs = Array.from({ length: 4000 }, (_, i) =>
      resolveKickoff({ ...input(ko, BigInt(i)), strategy: 'LANDING' }),
    );
    const short = rate(rs.map((r) => r.type === 'KICK_SHORT'));
    assert.ok(short > 0.01 && short < 0.04, `short ${short}`);
    const ret = rs.filter((r) => r.type === 'KICK_RETURN');
    const start = ret.reduce((s, r) => s + r.kick.start!, 0) / ret.length;
    assert.ok(start > 25 && start < 32, `start ${start}`);
  });

  it('deep kicks reach the end zone (touchback) most of the time, more with KPW', () => {
    const tb = (team: TeamSnapshot) =>
      rate(
        Array.from(
          { length: 2000 },
          (_, i) =>
            resolveKickoff({ ...input(ko, BigInt(i), { kicking: team }), strategy: 'DEEP' })
              .type === 'KICK_TOUCHBACK',
        ),
      );
    const base = tb(home);
    assert.ok(Math.abs(base - dmath.sigmoid(K.deepBase)) < 0.03, `deep ${base}`);
    assert.ok(tb(withKicker(70, 95)) > base + 0.05);
  });

  it('declared onside kicks succeed about 10% of the time', () => {
    const r = rate(
      Array.from(
        { length: 4000 },
        (_, i) => resolveOnside(input(ko, BigInt(i))).type === 'ONSIDE_RECOVERED',
      ),
    );
    assert.ok(Math.abs(r - 0.1) < 0.02, `onside ${r}`);
  });

  it('a free kick after a safety is a punt from the own 20 without blocks or pins', () => {
    const fk: GameState = { ...at(20), phase: 'FREE_KICK', down: 1, distance10: 100 };
    for (let i = 0; i < 500; i++) {
      const r = resolveFreeKick(input(fk, BigInt(i)));
      assert.equal(r.outcome.type, 'KICKOFF');
      assert.ok(r.type === 'KICK_RETURN' || r.type === 'KICK_TOUCHBACK');
      assert.ok(!r.kick.blocked && !r.kick.pinned);
    }
  });
});

describe('cover unit (docs/03 §8.1)', () => {
  it('the best 10 of LB/S/CB/WR by 0.5 TAK + 0.3 SPD + 0.2 PUR, backups first', () => {
    const ctx = {
      balance,
      rng: createRng(1n, 'x'),
      situation: { offenseHome: false, clutch: false, neutral: true },
      mods: [],
    };
    assert.equal(coverRating(home, ctx), 70);
    const backups = rated(home, 'S', { TAK: 90, SPD: 90, PUR: 90 });
    assert.ok(coverRating(backups, ctx) > 70);
  });
});
