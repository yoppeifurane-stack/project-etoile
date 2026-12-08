/**
 * The quarterback's read and what happens under pressure (docs/03 §6.6, §6.7).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BalanceSchema,
  CoveragesFileSchema,
  DefCallSchema,
  FormationSchema,
  FrontsFileSchema,
  OffPlaySchema,
  RoutesFileSchema,
  type BalanceConfig,
  type OffSlot,
} from '@etoile/content';
import { noSpread } from '../support/content.ts';
import {
  FactorLog,
  createRng,
  defenseSlots,
  dmath,
  lineup,
  offenseSlots,
  anticipation,
  perceptionNoise,
  readTime,
  resolveCoverage,
  resolveDropback,
  resolveRush,
  standardTeam,
  throwThreshold,
  type ActiveModifier,
  type CoveredRun,
  type DropbackInput,
  type DropbackResult,
  type PlayerSnapshot,
} from '../../src/index.ts';

const read = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/${file}`, import.meta.url), 'utf8'));
const balance: BalanceConfig = noSpread(BalanceSchema.parse(read('balance.json')));
const routes = RoutesFileSchema.parse(read('routes.json')).routes;
const { roles } = CoveragesFileSchema.parse(read('coverages.json'));
const fronts = FrontsFileSchema.parse(read('fronts.json')).fronts;
const play = (id: string) => OffPlaySchema.parse(read(`plays/offense/${id}.json`));
const call = (id: string) => DefCallSchema.parse(read(`plays/defense/${id}.json`));
const situation = { offenseHome: false, clutch: false, neutral: true };
const close = (a: number, b: number, tol: number, what = '') =>
  assert.ok(Math.abs(a - b) <= tol, `${what} ${a} vs ${b}`);

const home = standardTeam('HOME');
const away = standardTeam('AWAY');
const smash = play('SG_DBL_SMASH');
const offense = lineup(
  home,
  offenseSlots(FormationSchema.parse(read('formations/SHOTGUN.json')), '11'),
);
const defense = lineup(away, defenseSlots(fronts.find((f) => f.id === 'NICKEL')!));
const qb = offense.QB!;
const rated = (p: PlayerSnapshot, attrs: Partial<PlayerSnapshot['attrs']>): PlayerSnapshot => ({
  ...p,
  attrs: { ...p.attrs, ...attrs },
});

/** A route run with a fixed separation (no randomness), for the smash play. */
function run(slot: OffSlot, sepReady: number, drift = balance.sep.driftShortMan): CoveredRun {
  const routeId = smash.routes![slot]!.route;
  const route = routes.find((r) => r.id === routeId)!;
  return {
    receiverId: offense[slot]!.id,
    defenderId: null,
    routeId,
    readyTime: route.readyTime,
    sepReady,
    drift,
    driftCap: null,
    release: null,
    slot,
    cell: 'MD-S',
    coverage: 'ZONE',
    load: 0,
    help: 0,
  };
}

/** Balance without pocket movement (for tests about other stages). */
const noPocket: BalanceConfig = {
  ...balance,
  pocket: { ...balance.pocket, edgeBase: -50, insideBase: -50 },
};

const runs = (seps: Partial<Record<OffSlot, number>>) =>
  (['RB', 'X', 'Z', 'SL', 'Y'] as const).map((s) => run(s, seps[s] ?? -5));

function input(over: Partial<DropbackInput> = {}, seed = 1n): DropbackInput {
  return {
    qb,
    offense,
    defense,
    play: smash,
    runs: runs({}),
    routes,
    rush: { tPressure: 5, pressurer: 'AWAY-DE1', dropTime: balance.drop.SG_3 },
    down: 1,
    distance: 10,
    balance,
    rng: createRng(seed, 'qb-test'),
    situation,
    mods: [],
    ...over,
  };
}

const many = (over: Partial<DropbackInput>, n = 2000): DropbackResult[] =>
  Array.from({ length: n }, (_, i) => resolveDropback(input(over, BigInt(i))));
const share = (rs: DropbackResult[], f: (r: DropbackResult) => boolean) =>
  rs.filter(f).length / rs.length;

describe('read time, perception noise and threshold (§6.6)', () => {
  const ctx = { balance, rng: createRng(1n, 'x'), situation, mods: [] as ActiveModifier[] };

  it('read time: RDP 50 → 0.62 s, 99 → about 0.42 s', () => {
    close(readTime(rated(qb, { RDP: 50 }), ctx), 0.62, 1e-12);
    close(readTime(rated(qb, { RDP: 99 }), ctx), 0.424, 1e-12);
  });

  it('perception noise shrinks with RDP and AWR', () => {
    close(perceptionNoise(qb, ctx), 0.2 + 0.012 * 30, 1e-12);
    close(perceptionNoise(rated(qb, { RDP: 99, AWR: 99 }), ctx), 0.212, 1e-12);
  });

  it('threshold: base, aggression, gunslinger, third down short of the line, check-down', () => {
    const smashRoute = (id: string) => routes.find((r) => r.id === id)!;
    const t = (over: Partial<Parameters<typeof throwThreshold>[0]>) =>
      throwThreshold({
        route: smashRoute('CURL'),
        slot: 'X',
        isLast: false,
        down: 1,
        distance: 10,
        aggression: 0,
        gunslinger: false,
        balance,
        ...over,
      });
    close(t({}), balance.qb.thrBase, 1e-12);
    close(t({ aggression: 1 }), balance.qb.thrBase - balance.qb.aggressionK, 1e-12);
    close(t({ gunslinger: true }), balance.qb.thrBase - balance.qb.gunslingerBonus, 1e-12);
    close(
      t({ down: 3, distance: 15 }),
      balance.qb.thrBase + balance.qb.thirdDownPenalty,
      1e-12,
      'curl 11 < 15',
    );
    close(t({ down: 3, distance: 15, isLast: true }), balance.qb.thrBase, 1e-12, 'last read');
    close(t({ down: 3, distance: 8 }), balance.qb.thrBase, 1e-12, 'beyond the line');
    close(
      t({ route: smashRoute('CHECK'), slot: 'RB' }),
      balance.qb.thrBase - balance.qb.checkdownBonus,
      1e-12,
    );
  });
});

describe('the progression (§6.6)', () => {
  it('throws to the first read when he is open', () => {
    const r = resolveDropback(input({ runs: runs({ SL: 4 }) }));
    assert.equal(r.kind, 'THROW');
    if (r.kind !== 'THROW') return;
    assert.equal(r.target, 'SL');
    const corner = routes.find((x) => x.id === 'CORNER')!.readyTime;
    close(
      r.t,
      corner - balance.qb.anticipationBase,
      1e-12,
      'reads the corner just before the break',
    );
    close(r.trueSep, 4, 1e-12, 'separation when the receiver breaks');
    assert.equal(r.hurried, false);
    assert.equal(r.onRun, false);
  });

  it('moves on read by read; the hot route comes first', () => {
    const r = resolveDropback(input({ runs: runs({ Z: 6 }) }));
    assert.ok(r.kind === 'THROW' && r.target === 'Z');
    const rt = 0.62 - 0.004 * 20;
    close(r.t, 2.5 - balance.qb.anticipationBase + 3 * rt, 1e-9, 'SL, X, Y, then Z');
    const hot = resolveDropback(input({ runs: runs({ RB: 6, Z: 6 }), hotRoute: 'RB' }));
    assert.ok(hot.kind === 'THROW' && hot.target === 'RB');
  });

  it('a poor reader throws into closed windows more often', () => {
    const closed = { runs: runs({ SL: 0.2 }) };
    const poor = share(
      many({ ...closed, qb: rated(qb, { RDP: 40, AWR: 40 }) }),
      (r) => r.kind === 'THROW' && r.target === 'SL',
    );
    const good = share(
      many({ ...closed, qb: rated(qb, { RDP: 95, AWR: 95 }) }),
      (r) => r.kind === 'THROW' && r.target === 'SL',
    );
    assert.ok(poor > good + 0.1, `poor ${poor} vs good ${good}`);
  });

  it('with no one open the quarterback holds the ball until the pressure comes', () => {
    const r = resolveDropback(
      input({ rush: { tPressure: 10, pressurer: 'AWAY-DE1', dropTime: 1.4 } }),
    );
    assert.ok(r.t >= 10 - balance.qb.hurryWindow - 1e-9, `${r.kind} at ${r.t}`);
  });
});

describe('under pressure (§6.7)', () => {
  it('early pressure cuts the read short', () => {
    const rs = many(
      { runs: runs({ X: 6 }), rush: { tPressure: 1.6, pressurer: 'AWAY-DE1', dropTime: 1.4 } },
      300,
    );
    assert.ok(rs.every((r) => !(r.kind === 'THROW' && !r.hurried && !r.onRun)));
  });

  it('throws hurried to the best receiver seen if he was nearly open', () => {
    const rs = many({
      runs: runs({ SL: 1.0 }),
      rush: { tPressure: 3.0, pressurer: 'AWAY-DE1', dropTime: 1.4 },
    });
    const hurried = rs.filter((r) => r.kind === 'THROW' && r.hurried);
    assert.ok(hurried.length > 200);
    assert.ok(hurried.every((r) => r.kind === 'THROW' && r.target === 'SL'));
  });

  it('pressure before a slow read: he finds a receiver already open further down (T20-05)', () => {
    // The corner (first read) breaks at 2.5 s; the pressure comes at 2.4 s (hurry at 2.0 s). The
    // check-down (last read) has been ready since 1.8 s and is open: he dumps it off, hurried.
    const press = { rush: { tPressure: 2.4, pressurer: 'AWAY-DE1', dropTime: 1.4 } };
    const rs = many({ ...press, runs: runs({ RB: 3 }), balance: noPocket }, 600);
    const dump = share(rs, (r) => r.kind === 'THROW' && r.target === 'RB' && r.hurried);
    assert.ok(dump > 0.9, `dump-offs ${dump}`);
    const thrown = rs.find((r) => r.kind === 'THROW');
    assert.ok(thrown && thrown.kind === 'THROW');
    close(thrown.t, 2.0, 1e-9, 'thrown when the pressure comes');
    // Nobody ready and open: no dump-off (escape, throw-away, sack as before).
    const closed = many({ ...press, balance: noPocket }, 600);
    assert.ok(closed.every((r) => !(r.kind === 'THROW' && r.hurried)));
  });

  it('a mobile quarterback escapes more against a slow pursuer', () => {
    const pressure = { rush: { tPressure: 1.6, pressurer: 'AWAY-DE1', dropTime: 1.4 } };
    const esc = (r: DropbackResult) => r.kind === 'SCRAMBLE' || (r.kind === 'THROW' && r.onRun);
    const mobile = share(
      many({ ...pressure, qb: rated(qb, { SPD: 95, AGI: 95, ACC: 95, ELU: 95 }) }),
      esc,
    );
    const statue = share(
      many({ ...pressure, qb: rated(qb, { SPD: 45, AGI: 45, ACC: 45, ELU: 45 }) }),
      esc,
    );
    assert.ok(mobile > statue + 0.2, `${mobile} vs ${statue}`);
    close(
      share(many(pressure), esc),
      dmath.sigmoid(balance.escape.base + balance.escape.k_pkt * 0),
      0.03,
      'base rate',
    );
  });

  it('after escaping, an open receiver gets the ball on the run; otherwise he scrambles', () => {
    const pressure = { rush: { tPressure: 1.6, pressurer: 'AWAY-DE1', dropTime: 1.4 } };
    // The corner (Y) is not past its break when the pressure comes (no dump-off, T20-05).
    const onRun = many({ ...pressure, runs: runs({ Y: 3 }) }).filter(
      (r) => r.kind === 'THROW' && r.onRun,
    );
    assert.ok(onRun.length > 0 && onRun.every((r) => r.kind === 'THROW' && r.target === 'Y'));
    const nobody = many(pressure).filter((r) => r.kind === 'SCRAMBLE');
    assert.ok(nobody.length > 0);
    for (const r of nobody) {
      if (r.kind !== 'SCRAMBLE') continue;
      assert.ok(r.extra >= balance.escape.extraMin && r.extra <= balance.escape.extraMax);
    }
  });

  it('a smart quarterback throws it away more', () => {
    const pressure = { rush: { tPressure: 1.6, pressurer: 'AWAY-DE1', dropTime: 1.4 } };
    const smart = share(
      many({ ...pressure, qb: rated(qb, { DEC: 95 }) }),
      (r) => r.kind === 'THROW_AWAY',
    );
    const rash = share(
      many({ ...pressure, qb: rated(qb, { DEC: 40 }) }),
      (r) => r.kind === 'THROW_AWAY',
    );
    assert.ok(smart > 0.15 && rash < 0.01, `${smart} vs ${rash}`);
  });

  it('sacks lose 1–15 yards; about 7% are strips, the defense recovers 55%', () => {
    const sacks = many(
      { rush: { tPressure: 1.6, pressurer: 'AWAY-DE1', dropTime: 1.4 } },
      6000,
    ).filter((r) => r.kind === 'SACK');
    assert.ok(sacks.length > 1000);
    let strips = 0;
    let recovered = 0;
    for (const s of sacks) {
      if (s.kind !== 'SACK') continue;
      assert.ok(s.yards >= -15 && s.yards <= -1, `${s.yards}`);
      if (s.strip) strips++;
      if (s.strip && s.defenseRecovers) recovered++;
    }
    close(strips / sacks.length, dmath.sigmoid(balance.strip.base), 0.02, 'strip rate');
    close(recovered / strips, balance.strip.defenseRecovery, 0.12, 'recovery');
  });

  it('records escape, throw-away and strip as probabilities', () => {
    const log = new FactorLog();
    for (let i = 0; i < 50; i++)
      resolveDropback(
        input(
          { flog: log, rush: { tPressure: 1.6, pressurer: 'AWAY-DE1', dropTime: 1.4 } },
          BigInt(i),
        ),
      );
    const checks = new Set(log.entries.map((e) => e.check));
    for (const c of ['pocketMove', 'escape', 'throwAway', 'sackFinish', 'strip'])
      assert.ok(checks.has(c), c);
  });
});

describe('abilities (QB_READ, PRESSURE)', () => {
  const qbMod = (target: string, seconds: number): ActiveModifier => ({
    playerId: qb.id,
    abilityId: 'QB_QUICK_RELEASE',
    hook: 'QB_READ',
    modifier: { op: 'ADD_TIME', target, seconds },
  });

  it('a shorter hurry window lets the quarterback finish one more read', () => {
    // No pocket movement here, so only the hurry window decides.
    const late = {
      runs: runs({ RB: 6 }),
      rush: { tPressure: 4.9, pressurer: 'AWAY-DE1', dropTime: 1.4 },
      balance: noPocket,
    };
    const clean = (r: DropbackResult) =>
      r.kind === 'THROW' && r.target === 'RB' && !r.hurried && !r.onRun;
    assert.ok(!clean(resolveDropback(input(late))));
    assert.ok(clean(resolveDropback(input({ ...late, mods: [qbMod('HURRY_WINDOW', -0.2)] }))));
  });

  it('a faster read reaches the receiver sooner', () => {
    const a = resolveDropback(input({ runs: runs({ Z: 6 }) }));
    const b = resolveDropback(input({ runs: runs({ Z: 6 }), mods: [qbMod('READ_TIME', -0.1)] }));
    close(a.t - b.t, 0.3, 1e-9);
  });

  it('ADD_LOGIT on escape and strip', () => {
    const pressure = { rush: { tPressure: 1.6, pressurer: 'AWAY-DE1', dropTime: 1.4 } };
    const esc = (r: DropbackResult) => r.kind === 'SCRAMBLE' || (r.kind === 'THROW' && r.onRun);
    const boost: ActiveModifier = {
      playerId: qb.id,
      abilityId: 'QB_ESCAPE',
      hook: 'PRESSURE',
      modifier: { op: 'ADD_LOGIT', check: 'escape', value: 1.0 },
    };
    assert.ok(share(many({ ...pressure, mods: [boost] }), esc) > share(many(pressure), esc) + 0.15);
    const strip: ActiveModifier = {
      playerId: 'AWAY-DE1',
      abilityId: 'DL_STRIP',
      hook: 'PRESSURE',
      modifier: { op: 'ADD_LOGIT', check: 'strip', value: 0.8 },
    };
    const rate = (mods: ActiveModifier[]) => {
      const s = many({ ...pressure, mods }, 4000).filter((r) => r.kind === 'SACK');
      return s.filter((r) => r.kind === 'SACK' && r.strip).length / s.length;
    };
    assert.ok(rate([strip]) > rate([]) + 0.04);
  });
});

describe('with the real rush and coverage', () => {
  function snap(playId: string, callId: string, seed: bigint): DropbackResult {
    const p = play(playId);
    const c = call(callId);
    const formation = FormationSchema.parse(read(`formations/${p.formation}.json`));
    const front = fronts.find((f) => f.id === c.front)!;
    const off = lineup(home, offenseSlots(formation, p.personnel));
    const def = lineup(away, defenseSlots(front));
    const rng = createRng(seed, 'snap');
    const ctx = { balance, rng, situation, mods: [] };
    const rush = resolveRush({ ...ctx, offense: off, defense: def, play: p, call: c, front });
    const cov = resolveCoverage({
      ...ctx,
      offense: off,
      defense: def,
      alignment: formation.variants[p.personnel]!,
      play: p,
      call: c,
      roles,
      routes,
    });
    return resolveDropback({
      ...ctx,
      qb: off.QB!,
      offense: off,
      defense: def,
      play: p,
      runs: cov.runs,
      routes,
      rush,
      down: 1,
      distance: 10,
    });
  }
  const rates = (playId: string, callId: string) => {
    const rs = Array.from({ length: 1500 }, (_, i) => snap(playId, callId, BigInt(i)));
    return {
      sack: share(rs, (r) => r.kind === 'SACK'),
      thrown: share(rs, (r) => r.kind === 'THROW'),
    };
  };

  it('quick slants get the ball out against the blitz; deep shots get sacked more', () => {
    const quick = rates('SG_QUICK_SLANT', 'NICKEL_C0_BLITZ');
    const deep = rates('SG_FOUR_VERTS', 'NICKEL_C0_BLITZ');
    assert.ok(quick.thrown > 0.7, `quick throws ${quick.thrown}`);
    assert.ok(deep.sack > quick.sack, `sack deep ${deep.sack} vs quick ${quick.sack}`);
  });
});

describe('reproducibility', () => {
  it('same seed, same result; recording does not change the draws', () => {
    const o = { rush: { tPressure: 1.6, pressurer: 'AWAY-DE1', dropTime: 1.4 } };
    for (let i = 0; i < 30; i++) {
      assert.deepEqual(resolveDropback(input(o, BigInt(i))), resolveDropback(input(o, BigInt(i))));
      assert.deepEqual(
        resolveDropback(input({ ...o, flog: new FactorLog() }, BigInt(i))),
        resolveDropback(input(o, BigInt(i))),
      );
    }
  });
});

describe('T1-10b: anticipation (§6.6)', () => {
  const ctx = { balance, rng: createRng(1n, 'x'), situation, mods: [] as ActiveModifier[] };

  it('0.10 s at AWR 70, more with awareness, within 0 and 0.35 s', () => {
    close(anticipation(qb, 'HOME-WR1', ctx), 0.1, 1e-12);
    close(anticipation(rated(qb, { AWR: 99 }), 'HOME-WR1', ctx), 0.1 + 0.004 * 29, 1e-12);
    assert.equal(anticipation(rated(qb, { AWR: 1 }), 'HOME-WR1', ctx), 0);
    close(
      anticipation(qb, 'HOME-WR1', ctx, () => 0.5),
      balance.qb.anticipationMax,
      1e-12,
      'chemistry hook, capped',
    );
  });

  it('the chemistry hook makes that receiver readable earlier', () => {
    const plain = resolveDropback(input({ runs: runs({ SL: 4 }) }));
    const chem = resolveDropback(
      input({
        runs: runs({ SL: 4 }),
        anticipationBonus: (id) => (id === offense.SL!.id ? 0.15 : 0),
      }),
    );
    close(plain.t - chem.t, 0.15, 1e-12);
  });
});

describe('T1-10b: moving in the pocket (§6.7 step 0)', () => {
  const xOpen = { runs: runs({ X: 6 }) };
  /** The X read at 2.94 s comes after the hurry point; a successful move buys the time to make it. */
  const clean = (r: DropbackResult) =>
    r.kind === 'THROW' && r.target === 'X' && !r.hurried && !r.onRun;

  it('edge pressure: step up with sigmoid(edgeBase + k (PKT - 70)), +0.4 s', () => {
    const rs = many({ ...xOpen, rush: { tPressure: 3.1, pressurer: 'AWAY-DE1', dropTime: 1.4 } });
    close(share(rs, clean), dmath.sigmoid(balance.pocket.edgeBase), 0.03);
  });

  it('inside pressure: slide with sigmoid(insideBase + …), +0.25 s', () => {
    const rs = many({ ...xOpen, rush: { tPressure: 3.1, pressurer: 'AWAY-DT1', dropTime: 1.4 } });
    close(share(rs, clean), dmath.sigmoid(balance.pocket.insideBase), 0.03);
    const tight = many({
      ...xOpen,
      rush: { tPressure: 2.95, pressurer: 'AWAY-DT1', dropTime: 1.4 },
    });
    assert.equal(share(tight, clean), 0, '+0.25 s is not enough from 2.95 s');
  });

  it('pocket presence helps', () => {
    const o = { ...xOpen, rush: { tPressure: 3.1, pressurer: 'AWAY-DE1', dropTime: 1.4 } };
    assert.ok(
      share(many({ ...o, qb: rated(qb, { PKT: 95 }) }), clean) > share(many(o), clean) + 0.15,
    );
  });

  it('a second rusher right behind limits the time gained', () => {
    const rushers = [
      { slot: 'DE_L' as const, playerId: 'AWAY-DE1', arrival: 3.1 },
      { slot: 'DT_L' as const, playerId: 'AWAY-DT1', arrival: 3.2 },
    ];
    const rs = many({
      ...xOpen,
      rush: { tPressure: 3.1, pressurer: 'AWAY-DE1', dropTime: 1.4, rushers },
    });
    assert.equal(
      share(rs, clean),
      0,
      'new pressure 3.2 → hurry at 2.8, X read at 2.94 is still pressured',
    );
  });

  it('happens at most once per play', () => {
    for (let i = 0; i < 300; i++) {
      const log = new FactorLog();
      resolveDropback(
        input(
          { flog: log, rush: { tPressure: 2.0, pressurer: 'AWAY-DE1', dropTime: 1.4 } },
          BigInt(i),
        ),
      );
      assert.ok(log.entries.filter((e) => e.check === 'pocketMove').length <= 1);
    }
  });
});

describe('T1-10b: finishing the sack (§6.7 d)', () => {
  const swarmed = {
    rush: { tPressure: 1.6, pressurer: 'AWAY-DE1', dropTime: 1.4 },
    balance: noPocket,
  };
  const finished = (rs: DropbackResult[]) => {
    const s = rs.filter((r) => r.kind === 'SACK').length;
    const h = rs.filter((r) => r.kind === 'HIT_THROW').length;
    return s / (s + h);
  };

  it('the rusher brings the quarterback down with sigmoid(finishBase + k (TAK − (STR + ELU) / 2))', () => {
    close(finished(many(swarmed, 4000)), dmath.sigmoid(balance.sack.finishBase), 0.03);
  });

  it('a strong, elusive quarterback survives more, as a throw while being hit', () => {
    const tough = finished(many({ ...swarmed, qb: rated(qb, { STR: 95, ELU: 95 }) }, 4000));
    assert.ok(tough < finished(many(swarmed, 4000)) - 0.15);
  });
});
