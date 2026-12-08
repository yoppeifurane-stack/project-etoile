import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { z } from 'zod';
import {
  AbilitySchema,
  ArchetypesSchema,
  PositionsSchema,
  SchemesSchema,
  EpTableSchema,
  POSITIONS,
  RatingsSchema,
  LeagueSchema,
  colorDistance,
  colorsClash,
  BalanceSchema,
  CoveragesFileSchema,
  DefCallSchema,
  FormationSchema,
  FrontsFileSchema,
  OffPlaySchema,
  RoutesFileSchema,
  RuleSetSchema,
  RunConceptsFileSchema,
} from '../src/index.ts';
import {
  balanceExample,
  coveragesExample,
  defCallExample,
  frontsExample,
  insideZoneExample,
  routesExample,
  rulesExample,
  runConceptsExample,
  shotgunExample,
  smashExample,
} from './fixtures.ts';

function valid(schema: z.ZodType, data: unknown): void {
  const r = schema.safeParse(data);
  assert.ok(r.success, r.success ? '' : JSON.stringify(r.error.issues, null, 2));
}

/** Expects a failure; if `path` is given, some issue must point at it. */
function invalid(schema: z.ZodType, data: unknown, path?: (string | number)[]): void {
  const r = schema.safeParse(data);
  assert.equal(r.success, false, 'expected the data to be rejected');
  if (path && !r.success) {
    const want = JSON.stringify(path);
    assert.ok(
      r.error.issues.some((i) => JSON.stringify(i.path) === want),
      `no issue at ${want}: ${JSON.stringify(r.error.issues.map((i) => i.path))}`,
    );
  }
}

describe('BalanceSchema (docs/03 §15)', () => {
  it('accepts the example from the design doc', () => valid(BalanceSchema, balanceExample()));

  it('rejects a missing coefficient', () => {
    const b = balanceExample() as Record<string, unknown>;
    delete (b.rush as Record<string, unknown>).k;
    invalid(BalanceSchema, b, ['rush', 'k']);
  });

  it('rejects unknown keys (typos)', () => {
    const b = balanceExample();
    invalid(BalanceSchema, { ...b, zone: { ...b.zone, Z00: 1 } }, ['zone']);
    invalid(BalanceSchema, { ...b, extra: {} });
  });

  it('rejects kickoff spots (they belong to rules.json)', () => {
    const b = balanceExample();
    invalid(BalanceSchema, { ...b, kickoff: { ...b.kickoff, touchbackSpot: 35 } }, ['kickoff']);
  });

  it('rejects non-numbers, non-finite numbers and non-positive sigmas', () => {
    const b = balanceExample();
    invalid(BalanceSchema, { ...b, rush: { ...b.rush, base: '2.9' } }, ['rush', 'base']);
    invalid(BalanceSchema, { ...b, rush: { ...b.rush, base: Infinity } }, ['rush', 'base']);
    invalid(BalanceSchema, { ...b, sep: { ...b.sep, sigma: 0 } }, ['sep', 'sigma']);
  });

  it('rejects a malformed version', () => {
    invalid(BalanceSchema, { ...balanceExample(), version: '1' }, ['version']);
  });
});

describe('RuleSetSchema (docs/03 §2)', () => {
  it('accepts the documented rules', () => valid(RuleSetSchema, rulesExample()));

  it('rejects out-of-field spots and bad periods', () => {
    const r = rulesExample();
    invalid(RuleSetSchema, { ...r, kickoff: { ...r.kickoff, spot: 120 } }, ['kickoff', 'spot']);
    invalid(RuleSetSchema, { ...r, twoMinuteWarning: { ...r.twoMinuteWarning, periods: [5] } }, [
      'twoMinuteWarning',
      'periods',
      0,
    ]);
  });

  it('rejects a regular-season overtime without a period limit', () => {
    const r = rulesExample();
    const { maxPeriods: _drop, ...regular } = r.overtime.regular;
    invalid(RuleSetSchema, { ...r, overtime: { ...r.overtime, regular } }, [
      'overtime',
      'regular',
      'maxPeriods',
    ]);
  });
});

describe('FormationSchema (docs/03 §3.3–3.4)', () => {
  it('accepts Shotgun Doubles', () => valid(FormationSchema, shotgunExample()));

  it('rejects a variant whose slots do not match the personnel', () => {
    const f = shotgunExample();
    // 11 personnel = 1 RB, 1 TE, 3 WR. Replacing SL with Y2 gives 2 TEs.
    const { SL: _sl, ...rest } = f.variants['11'];
    invalid(FormationSchema, { ...f, variants: { '11': { ...rest, Y2: 'INLINE_L' } } }, [
      'variants',
      '11',
    ]);
  });

  it('rejects a variant without 11 players or without the full line', () => {
    const f = shotgunExample();
    const { RT: _rt, ...noRt } = f.variants['11'];
    invalid(FormationSchema, { ...f, variants: { '11': noRt } }, ['variants', '11']);
    invalid(FormationSchema, { ...f, variants: { '11': { ...f.variants['11'], LT: 'WL' } } }, [
      'variants',
      '11',
    ]);
  });

  it('accepts Empty with 00 personnel using the fifth receiver slot S3', () => {
    const ol = { LT: 'OL', LG: 'OL', C: 'OL', RG: 'OL', RT: 'OL' };
    valid(FormationSchema, {
      id: 'EMPTY',
      name: 'Empty',
      nameJa: 'エンプティ',
      qb: 'SHOTGUN',
      variants: {
        '00': { QB: 'BF', X: 'WL', SL: 'SL', S3: 'SR', SR: 'MD', Z: 'WR', ...ol },
        '10': { QB: 'BF', RB: 'SR', X: 'WL', SL: 'SL', SR: 'MD', Z: 'WR', ...ol },
      },
    });
  });

  it('accepts Goal Line with 13 personnel using the third TE slot Y3', () => {
    const ol = { LT: 'OL', LG: 'OL', C: 'OL', RG: 'OL', RT: 'OL' };
    valid(FormationSchema, {
      id: 'GOAL_LINE',
      name: 'Goal Line',
      nameJa: 'ゴールライン',
      qb: 'UNDER_CENTER',
      variants: {
        '13': { QB: 'BF', RB: 'BF', Y: 'INLINE_R', Y2: 'INLINE_L', Y3: 'INLINE_R', X: 'WL', ...ol },
      },
    });
  });

  it('rejects S3 when the personnel has fewer than five receivers', () => {
    const f = shotgunExample();
    const { Y: _y, ...rest } = f.variants['11'];
    invalid(FormationSchema, { ...f, variants: { '11': { ...rest, S3: 'SR' } } }, [
      'variants',
      '11',
    ]);
  });

  it('rejects an empty variants map and unknown slots', () => {
    invalid(FormationSchema, { ...shotgunExample(), variants: {} }, ['variants']);
    const f = shotgunExample();
    invalid(FormationSchema, { ...f, variants: { '11': { ...f.variants['11'], WR3: 'WR' } } });
  });
});

describe('RoutesFileSchema (docs/03 §6.1)', () => {
  it('accepts short, deep and screen routes', () => valid(RoutesFileSchema, routesExample()));

  it('requires man/zone values except for screens', () => {
    const r = routesExample();
    const [slant, go, bubble] = r.routes;
    invalid(RoutesFileSchema, { ...r, routes: [{ ...slant, baseMan: null }, go, bubble] }, [
      'routes',
      0,
      'baseMan',
    ]);
    invalid(RoutesFileSchema, { ...r, routes: [slant, go, { ...bubble, zoneBonus: 0 }] }, [
      'routes',
      2,
      'zoneBonus',
    ]);
  });

  it('a sight adjust is a quicker route that has none itself (T20-05)', () => {
    const r = routesExample();
    const [slant, go, bubble] = r.routes;
    valid(RoutesFileSchema, { ...r, routes: [slant, { ...go, sightAdjust: slant!.id }, bubble] });
    for (const to of ['NOPE', bubble!.id, go!.id])
      invalid(RoutesFileSchema, { ...r, routes: [slant, { ...go, sightAdjust: to }, bubble] }, [
        'routes',
        1,
        'sightAdjust',
      ]);
    invalid(
      RoutesFileSchema,
      { ...r, routes: [{ ...slant, sightAdjust: go!.id }, go, bubble] },
      ['routes', 0, 'sightAdjust'],
    );
  });

  it('screens say how many linemen block; other routes do not (T1-11)', () => {
    const r = routesExample();
    const [slant, go, bubble] = r.routes;
    const { screenOl: _omit, ...noOl } = bubble!;
    invalid(RoutesFileSchema, { ...r, routes: [slant, go, noOl] }, ['routes', 2, 'screenOl']);
    invalid(RoutesFileSchema, { ...r, routes: [{ ...slant, screenOl: 2 }, go, bubble] }, [
      'routes',
      0,
      'screenOl',
    ]);
  });

  it('rejects bad lateral moves and catch depth ranges', () => {
    const r = routesExample();
    const [slant, go, bubble] = r.routes;
    const badCols = { ...slant, lateral: { dir: 'IN', cols: { min: 3, max: 2 } } };
    invalid(RoutesFileSchema, { ...r, routes: [badCols, go, bubble] }, [
      'routes',
      0,
      'lateral',
      'cols',
    ]);
    const noneWithCols = { ...go, lateral: { dir: 'NONE', cols: { min: 1, max: 1 } } };
    invalid(RoutesFileSchema, { ...r, routes: [slant, noneWithCols, bubble] }, [
      'routes',
      1,
      'lateral',
      'cols',
    ]);
    const badDepth = { ...go, catchDepth: { min: 40, max: 25 } };
    invalid(RoutesFileSchema, { ...r, routes: [slant, badDepth, bubble] }, [
      'routes',
      1,
      'catchDepth',
    ]);
  });

  it('rejects duplicate ids and bad id format', () => {
    const r = routesExample();
    const [slant, go, bubble] = r.routes;
    invalid(RoutesFileSchema, { ...r, routes: [slant, { ...go, id: 'SLANT' }, bubble] }, [
      'routes',
      1,
      'id',
    ]);
    invalid(RoutesFileSchema, { ...r, routes: [{ ...slant, id: 'slant' }, go, bubble] }, [
      'routes',
      0,
      'id',
    ]);
  });
});

describe('CoveragesFileSchema (docs/03 §6.5)', () => {
  it('accepts role templates and Cover 3', () => valid(CoveragesFileSchema, coveragesExample()));

  it('a coverage disguises as another existing coverage (T1-16)', () => {
    const c = coveragesExample();
    const [c3, c0] = c.coverages;
    invalid(CoveragesFileSchema, { ...c, coverages: [{ ...c3!, disguiseAs: 'C3' }, c0] }, [
      'coverages',
      0,
      'disguiseAs',
    ]);
    invalid(CoveragesFileSchema, { ...c, coverages: [{ ...c3!, disguiseAs: 'NOPE' }, c0] }, [
      'coverages',
      0,
      'disguiseAs',
    ]);
  });

  it('rejects responsibilities outside 0..1', () => {
    const c = coveragesExample();
    const [d3, ...rest] = c.roles;
    const bad = { ...d3, cells: [{ col: 'W', depth: 'D', resp: 1.5 }] };
    invalid(CoveragesFileSchema, { ...c, roles: [bad, ...rest] }, ['roles', 0, 'cells', 0, 'resp']);
  });

  it('requires cells for zone roles and forbids them for man/rush roles', () => {
    const c = coveragesExample();
    const roles = c.roles.map((r) =>
      r.id === 'D3'
        ? { ...r, cells: [] }
        : r.id === 'MAN'
          ? { ...r, cells: [{ col: 'MD', depth: 'S', resp: 1 }] }
          : r,
    );
    const idxD3 = roles.findIndex((r) => r.id === 'D3');
    const idxMan = roles.findIndex((r) => r.id === 'MAN');
    invalid(CoveragesFileSchema, { ...c, roles }, ['roles', idxD3, 'cells']);
    invalid(CoveragesFileSchema, { ...c, roles }, ['roles', idxMan, 'cells']);
  });

  it('rejects coverages that use unknown or non-zone roles', () => {
    const c = coveragesExample();
    const [c3] = c.coverages;
    const zones = [...c3!.zones, { role: 'NOPE', side: 'L' }, { role: 'MAN', side: 'L' }];
    invalid(CoveragesFileSchema, { ...c, coverages: [{ ...c3, zones }] }, [
      'coverages',
      0,
      'zones',
      7,
      'role',
    ]);
    invalid(CoveragesFileSchema, { ...c, coverages: [{ ...c3, zones }] }, [
      'coverages',
      0,
      'zones',
      8,
      'role',
    ]);
  });

  it('rejects an inverted rush range', () => {
    const c = coveragesExample();
    const [c3] = c.coverages;
    invalid(
      CoveragesFileSchema,
      { ...c, coverages: [{ ...c3, typicalRush: { min: 5, max: 4 } }] },
      ['coverages', 0, 'typicalRush'],
    );
  });
});

describe('RunConceptsFileSchema (docs/03 §7.1, §7.4)', () => {
  it('accepts zone and gap concepts', () => valid(RunConceptsFileSchema, runConceptsExample()));

  it('rejects an empty target and an unknown scheme', () => {
    const r = runConceptsExample();
    const [iz, counter] = r.concepts;
    invalid(RunConceptsFileSchema, { ...r, concepts: [{ ...iz, targetGaps: [] }, counter] }, [
      'concepts',
      0,
      'targetGaps',
    ]);
    invalid(RunConceptsFileSchema, { ...r, concepts: [{ ...iz, scheme: 'OPTION' }, counter] }, [
      'concepts',
      0,
      'scheme',
    ]);
  });
});

describe('FrontsFileSchema (docs/03 §3.5, §7.2)', () => {
  it('accepts the 4-3 front', () => valid(FrontsFileSchema, frontsExample()));

  it('rejects a front without 11 distinct slots', () => {
    const f = frontsExample();
    const [base] = f.fronts;
    invalid(FrontsFileSchema, { ...f, fronts: [{ ...base, slots: base!.slots.slice(0, 10) }] }, [
      'fronts',
      0,
      'slots',
    ]);
    const dup = [...base!.slots.slice(0, 10), base!.slots[0]];
    invalid(FrontsFileSchema, { ...f, fronts: [{ ...base, slots: dup }] }, ['fronts', 0, 'slots']);
  });

  it('rejects a box count that disagrees with the inBox flags', () => {
    const f = frontsExample();
    const [base] = f.fronts;
    invalid(FrontsFileSchema, { ...f, fronts: [{ ...base, box: 6 }] }, ['fronts', 0, 'box']);
  });
});

describe('OffPlaySchema (docs/03 §16)', () => {
  it('accepts the Smash example from the design doc', () => valid(OffPlaySchema, smashExample()));
  it('accepts a run play', () => valid(OffPlaySchema, insideZoneExample()));

  it('rejects a progression slot that has no route', () => {
    invalid(OffPlaySchema, { ...smashExample(), progression: ['SL', 'X', 'SR'] }, [
      'progression',
      2,
    ]);
  });

  it('rejects duplicate progression entries', () => {
    invalid(OffPlaySchema, { ...smashExample(), progression: ['SL', 'SL'] }, ['progression', 1]);
  });

  it('requires pass fields on passes and forbids them on runs', () => {
    const { drop: _d, ...noDrop } = smashExample();
    invalid(OffPlaySchema, noDrop, ['drop']);
    invalid(OffPlaySchema, { ...insideZoneExample(), drop: 'UC_3' }, ['drop']);
    const { run: _r, ...noRun } = insideZoneExample();
    invalid(OffPlaySchema, noRun, ['run']);
  });

  it('rejects a family that does not fit the kind', () => {
    invalid(OffPlaySchema, { ...insideZoneExample(), family: 'DEEP_SHOT' }, ['family']);
    invalid(OffPlaySchema, { ...smashExample(), family: 'RUN_INSIDE' }, ['family']);
    invalid(OffPlaySchema, { ...smashExample(), family: 'DRAW' }, ['family']);
    valid(OffPlaySchema, { ...insideZoneExample(), family: 'DRAW' });
  });

  it('uses the family names of docs/03 §11.2 only', () => {
    for (const old of ['DEEP', 'INSIDE_RUN', 'OUTSIDE_RUN', 'SHORT_YARDAGE']) {
      invalid(OffPlaySchema, { ...smashExample(), family: old }, ['family']);
    }
  });

  it('ties PLAY_ACTION to the PA drops (PA_UC, PA_SG, BOOT)', () => {
    valid(OffPlaySchema, { ...smashExample(), family: 'PLAY_ACTION', drop: 'PA_SG' });
    valid(OffPlaySchema, { ...smashExample(), family: 'PLAY_ACTION', drop: 'BOOT' });
    invalid(OffPlaySchema, { ...smashExample(), family: 'PLAY_ACTION', drop: 'SG_3' }, ['drop']);
    invalid(OffPlaySchema, { ...smashExample(), family: 'QUICK', drop: 'PA_SG' }, ['drop']);
  });

  it('matches the number of free routes to the protection (docs/03 §6.2.1)', () => {
    const s = smashExample();
    // SLIDE_6: 4 free routes + RB check-release.
    invalid(OffPlaySchema, { ...s, protection: 'FIVE' }, ['protection']);
    invalid(OffPlaySchema, { ...s, protection: 'MAX_7' }, ['protection']);
    const { RB: _rb, ...fourRoutes } = s.routes;
    valid(OffPlaySchema, { ...s, routes: fourRoutes, progression: ['SL', 'X', 'Y', 'Z'] });
    const five = { ...s.routes, RB: { route: 'CHECK' } };
    valid(OffPlaySchema, { ...s, protection: 'FIVE', routes: five });
    const { Y: _y, RB: _r, ...three } = s.routes;
    valid(OffPlaySchema, {
      ...s,
      protection: 'MAX_7',
      routes: three,
      progression: ['SL', 'X', 'Z'],
    });
  });

  it('rejects unknown personnel, routes on linemen and non-positive weights', () => {
    invalid(OffPlaySchema, { ...smashExample(), personnel: '31' }, ['personnel']);
    const s = smashExample();
    invalid(OffPlaySchema, { ...s, routes: { ...s.routes, LT: { route: 'FLAT' } } }, [
      'routes',
      'LT',
    ]);
    invalid(OffPlaySchema, { ...s, baseWeight: 0 }, ['baseWeight']);
  });
});

describe('DefCallSchema (docs/08 §12, docs/03 §6.2.1)', () => {
  it('accepts a base Cover 3 call', () => valid(DefCallSchema, defCallExample()));

  it('rejects fewer than 3 or more than 7 rushers', () => {
    const d = defCallExample();
    const three = {
      ...d.assignments,
      DE_L: { role: 'HK', side: 'L' },
      DE_R: { role: 'HK', side: 'R' },
    };
    invalid(DefCallSchema, { ...d, assignments: three }, ['assignments']);
    const all = Object.fromEntries(Object.keys(d.assignments).map((k) => [k, { role: 'RUSH' }]));
    invalid(DefCallSchema, { ...d, assignments: all }, ['assignments']);
  });

  it('requires a man target exactly for MAN assignments', () => {
    const d = defCallExample();
    invalid(DefCallSchema, { ...d, assignments: { ...d.assignments, CB1: { role: 'MAN' } } }, [
      'assignments',
      'CB1',
      'manTarget',
    ]);
    valid(DefCallSchema, {
      ...d,
      assignments: {
        ...d.assignments,
        CB1: { role: 'MAN', manTarget: { kind: 'OUTSIDE', side: 'L' } },
      },
    });
    invalid(
      DefCallSchema,
      {
        ...d,
        assignments: {
          ...d.assignments,
          FS: { role: 'D3M', side: 'M', manTarget: { kind: 'TE' } },
        },
      },
      ['assignments', 'FS', 'manTarget'],
    );
  });

  it('requires a blitz label exactly when 5 or more rush (docs/03 §6.2.1)', () => {
    const d = defCallExample();
    const five = { ...d.assignments, MLB: { role: 'RUSH' } };
    invalid(DefCallSchema, { ...d, assignments: five }, ['blitz']);
    valid(DefCallSchema, { ...d, assignments: five, blitz: 'MIKE' });
    invalid(DefCallSchema, { ...d, blitz: 'MIKE' }, ['blitz']);
  });

  it('allows press only on MAN assignments', () => {
    const d = defCallExample();
    valid(DefCallSchema, {
      ...d,
      assignments: {
        ...d.assignments,
        CB1: { role: 'MAN', manTarget: { kind: 'OUTSIDE', side: 'L' }, press: true },
      },
    });
    invalid(
      DefCallSchema,
      { ...d, assignments: { ...d.assignments, CB1: { role: 'D3', side: 'L', press: true } } },
      ['assignments', 'CB1', 'press'],
    );
  });

  it('rejects calls that do not assign 11 players', () => {
    const d = defCallExample();
    const { SS: _ss, ...ten } = d.assignments;
    invalid(DefCallSchema, { ...d, assignments: ten }, ['assignments']);
  });
});

describe('EpTableSchema (docs/03 §11.6, T1-25)', () => {
  const example = () => ({
    engineVersion: '0.5.0',
    matches: 10,
    seed: '1',
    ballOnStep: 50,
    distanceBuckets: [3, 10, 99],
    ep: [1, 2, 3, 4].map(() => [
      [0, -0.5, -1],
      [3, 2.5, 2],
    ]),
    kickoff: 0.6,
    pat: 0.95,
    conversion: [0.7, 0.55, 0.3],
    puntEnd: [50, 80],
  });

  it('accepts a complete table', () => valid(EpTableSchema, example()));

  it('rejects rows or cells that do not match the buckets', () => {
    const t = example();
    t.ep[0]!.pop();
    invalid(EpTableSchema, t, ['ep', 0]);
    const u = example();
    u.ep[2]![1]!.pop();
    invalid(EpTableSchema, u, ['ep', 2, 1]);
    invalid(EpTableSchema, { ...example(), distanceBuckets: [10, 3, 99] }, ['distanceBuckets', 1]);
    invalid(EpTableSchema, { ...example(), puntEnd: [50] }, ['puntEnd']);
  });
});

describe('LeagueSchema (docs/02 §4.1, ADR-004)', () => {
  const real = () =>
    JSON.parse(readFileSync(new URL('../../../content/league.json', import.meta.url), 'utf8')) as {
      teams: Record<string, unknown>[];
      conferences: { divisions: unknown[] }[];
    };

  it('accepts the league of content/ (32 clubs, 2 × 4 × 4, 8 main, one user team)', () =>
    valid(LeagueSchema, real()));

  it('rejects a wrong shape: a missing club, a fifth division', () => {
    const l = real();
    l.teams.pop();
    invalid(LeagueSchema, l, ['teams']);
    const m = real();
    m.conferences[0]!.divisions.push({ id: 'SOL_X', name: 'X' });
    invalid(LeagueSchema, m, ['conferences', 0, 'divisions']);
  });

  it('rejects duplicate ids, a name that is not city + nickname, unknown divisions', () => {
    const l = real();
    l.teams[1]!.id = l.teams[0]!.id;
    invalid(LeagueSchema, l, ['teams', 1, 'id']);
    const m = real();
    m.teams[0]!.name = 'Somebody';
    invalid(LeagueSchema, m, ['teams', 0, 'name']);
    const n = real();
    n.teams[0]!.division = 'NOWHERE';
    invalid(LeagueSchema, n, ['teams', 0, 'division']);
  });

  it('rejects a real team nickname (T3-00), clashing colours, a non-main user team', () => {
    const l = real();
    const g = l.teams.findIndex((t) => !t.main);
    const t = l.teams[g]!;
    t.nickname = 'Steeler';
    t.name = `${t.city as string} Steeler`;
    invalid(LeagueSchema, l, ['teams', g, 'nickname']);
    const m = real();
    m.teams[g]!.colors = { ...(m.teams[0]!.colors as object) };
    invalid(LeagueSchema, m, ['teams', g, 'colors']);
    const n = real();
    n.teams[g]!.user = true;
    invalid(LeagueSchema, n, ['teams', g, 'user']);
  });

  it('colour distance: identical 0, black and white far apart; clash needs both colours', () => {
    assert.equal(colorDistance('#123456', '#123456'), 0);
    assert.ok(colorDistance('#000000', '#FFFFFF') > 99);
    const a = { primary: '#0B2545', secondary: '#A5ACAF' };
    assert.ok(colorsClash(a, { primary: '#0B2545', secondary: '#A5ACAF' }));
    assert.ok(colorsClash(a, { primary: '#A5ACAF', secondary: '#0B2545' }));
    assert.ok(!colorsClash(a, { primary: '#0B2545', secondary: '#FFD100' }));
  });
});

describe('RatingsSchema (docs/04 §3–4, T2-01)', () => {
  const example = () => ({
    version: '0.1.0',
    displayGroup: Object.fromEntries(POSITIONS.map((p) => [p, 'QB'])),
    displayStats: { QB: [{ key: 'ARM', ja: '肩力', weights: { THP: 1 } }] },
    ovrGroup: Object.fromEntries(POSITIONS.map((p) => [p, 'QB'])),
    ovrWeights: { QB: { SAC: 0.5, THP: 0.5 } },
    ranks: [
      { rank: 'S', min: 90 },
      { rank: 'G', min: 1 },
    ],
    stars: [
      { stars: 5, min: 85 },
      { stars: 1, min: 1 },
    ],
  });

  it('accepts weights adding up to 1 and known groups', () => valid(RatingsSchema, example()));

  it('rejects weights not adding up to 1, unknown groups and unordered bands', () => {
    invalid(RatingsSchema, { ...example(), ovrWeights: { QB: { SAC: 0.5, THP: 0.4 } } }, [
      'ovrWeights',
      'QB',
    ]);
    invalid(RatingsSchema, { ...example(), ovrGroup: { ...example().ovrGroup, QB: 'XX' } }, [
      'ovrGroup',
      'QB',
    ]);
    const { K: _k, ...noKicker } = example().displayGroup;
    void _k;
    invalid(RatingsSchema, { ...example(), displayGroup: noKicker }, ['displayGroup', 'K']);
    invalid(
      RatingsSchema,
      {
        ...example(),
        ranks: [
          { rank: 'G', min: 1 },
          { rank: 'S', min: 90 },
        ],
      },
      ['ranks'],
    );
    invalid(RatingsSchema, { ...example(), stars: [{ stars: 5, min: 85 }] }, ['stars']);
  });
});

describe('ArchetypesSchema and SchemesSchema (docs/04 §6, T2-02)', () => {
  const arch = (neutral: string) => ({
    version: '0.1.0',
    neutralRms: 2.5,
    groups: {
      QB: {
        neutral,
        archetypes: [{ id: 'QB_POCKET', ja: 'パス特化型', template: { ACCURACY: 1 } }],
      },
    },
  });

  it('the neutral style must be one of the group', () => {
    valid(ArchetypesSchema, arch('QB_POCKET'));
    invalid(ArchetypesSchema, arch('QB_OTHER'), ['groups', 'QB', 'neutral']);
  });

  const schemeBase = {
    version: '0.1.0',
    fitScale: 5,
    samples: 10,
    situations: [{ down: 1, toGo: 10, ballOn: 25, weight: 1 }],
    personnel: [{ personnel: '11', weight: 1 }],
  };

  it('scheme relevance: known families, weights adding up to 1', () => {
    valid(SchemesSchema, {
      ...schemeBase,
      relevance: { QUICK: { QB: { SAC: 1 } }, BLITZ: { DL: { FMV: 0.5, PMV: 0.5 } } },
    });
    invalid(SchemesSchema, { ...schemeBase, relevance: { QUICK: { QB: { SAC: 0.5 } } } }, [
      'relevance',
      'QUICK',
      'QB',
    ]);
    invalid(SchemesSchema, { ...schemeBase, relevance: { HAIL: { QB: { SAC: 1 } } } }, [
      'relevance',
    ]);
  });
});

describe('PositionsSchema (docs/04 §5, T2-03)', () => {
  const example = (own = 100) => ({
    version: '0.1.0',
    proficiency: Object.fromEntries(POSITIONS.map((p) => [p, { [p]: p === 'OT' ? own : 100 }])),
    blank: { min: 0, max: 15 },
    qbFromOthers: 0,
    qbToOthers: 10,
    convert: { weekly: 5, bonusMax: 2, capAboveInitial: 50 },
  });

  it('every natural position at 100', () => {
    valid(PositionsSchema, example());
    invalid(PositionsSchema, example(90), ['proficiency', 'OT', 'OT']);
  });
});

describe('AbilitySchema (docs/04 §7.3, T2-04)', () => {
  const example = () => ({
    id: 'QB_FIELD_GENERAL',
    name: 'Field General',
    nameJa: '司令塔',
    description: '守備の配置を読み、プレー前に最適な選択へ切り替える。',
    rarity: 'ELITE',
    category: 'POSITIVE',
    positions: ['QB'],
    hooks: ['PRE_SNAP_READ'],
    conditions: [{ type: 'ON_FIELD' }, { type: 'DOWN_IN', downs: [3, 4] }],
    effects: [
      { op: 'ADD_LOGIT', check: 'coverageRead', value: 1.2 },
      { op: 'GRANT_OPTION', option: 'AUDIBLE_AUTHORITY', hook: 'PRE_SNAP_READ' },
    ],
    procChance: 1,
    limits: null,
    relatedAttrs: ['AWR', 'RDP'],
    ui: { icon: 'crown', logTemplate: '{player}がカバレッジを見抜いた' },
  });

  it('accepts the example of docs/04 §7.3', () => valid(AbilitySchema, example()));

  it('a COMBO has combo parts, and only a COMBO does (T2-08)', () => {
    const parts = { parts: [['OL_WALL'], ['OL_ANCHOR']] };
    valid(AbilitySchema, { ...example(), category: 'COMBO', combo: parts });
    invalid(AbilitySchema, { ...example(), category: 'COMBO' }, ['combo']);
    invalid(AbilitySchema, { ...example(), combo: parts }, ['combo']);
  });

  it('rejects unknown hooks, operations, checks and conditions', () => {
    invalid(AbilitySchema, { ...example(), hooks: ['NOWHERE'] }, ['hooks', 0]);
    invalid(AbilitySchema, { ...example(), effects: [{ op: 'TELEPORT' }] }, ['effects', 0, 'op']);
    invalid(
      AbilitySchema,
      { ...example(), effects: [{ op: 'ADD_LOGIT', check: 'teleport', value: 1 }] },
      ['effects', 0, 'check'],
    );
    // A condition is one of the vocabulary or NOT one: an unknown type fails the whole union.
    invalid(AbilitySchema, { ...example(), conditions: [{ type: 'FULL_MOON' }] }, [
      'conditions',
      0,
    ]);
    valid(AbilitySchema, {
      ...example(),
      conditions: [{ type: 'NOT', condition: { type: 'HURRIED' } }],
    });
    invalid(AbilitySchema, { ...example(), procChance: 1.5 }, ['procChance']);
  });
});

describe('venues: the scene photo prompt draws (T13-06)', () => {
  it('expressions and head angles are English and not empty', async () => {
    const { VenuesSchema } = await import('../src/index.ts');
    const v = JSON.parse(readFileSync(new URL('../../../content/scenes/venues.json', import.meta.url), 'utf8'));
    assert.ok(VenuesSchema.safeParse(v).success);
    assert.equal(VenuesSchema.safeParse({ ...v, photo: { ...v.photo, expressions: [...v.photo.expressions, '柔らかい笑顔です'] } }).success, false);
    assert.equal(VenuesSchema.safeParse({ ...v, photo: { ...v.photo, heads: [] } }).success, false);
  });
});
