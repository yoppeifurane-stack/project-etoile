/**
 * Zone coverage and the coverage of a whole play (docs/03 §4.2, §6.5, §6.4 help, §6.11).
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
  type DefCall,
  type Route,
} from '@etoile/content';
import { noSpread } from '../support/content.ts';
import {
  attentionShare,
  catchCell,
  createRng,
  defenseSlots,
  lineup,
  offenseSlots,
  patternMatch,
  resolveCoverage,
  respCells,
  separationAt,
  stickToGo,
  standardTeam,
  zoneDefenders,
  zoneQuality,
  zoneSeparation,
  type ActiveModifier,
  type CoverageInput,
  type CoveredRun,
  type PlayerSnapshot,
} from '../../src/index.ts';

const read = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/${file}`, import.meta.url), 'utf8'));
const balance: BalanceConfig = noSpread(BalanceSchema.parse(read('balance.json')));
const routes = RoutesFileSchema.parse(read('routes.json')).routes;
const { roles } = CoveragesFileSchema.parse(read('coverages.json'));
const fronts = FrontsFileSchema.parse(read('fronts.json')).fronts;
const route = (id: string): Route => routes.find((r) => r.id === id)!;
const role = (id: string) => roles.find((r) => r.id === id)!;
const play = (id: string) => OffPlaySchema.parse(read(`plays/offense/${id}.json`));
const call = (id: string): DefCall => DefCallSchema.parse(read(`plays/defense/${id}.json`));
const situation = { offenseHome: false, clutch: false, neutral: true };
const close = (a: number, b: number, tol: number, what = '') =>
  assert.ok(Math.abs(a - b) <= tol, `${what} ${a} vs ${b}`);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

function input(
  playId: string,
  c: DefCall | string,
  seed = 1n,
  over: Partial<CoverageInput> = {},
): CoverageInput {
  const p = play(playId);
  const dc = typeof c === 'string' ? call(c) : c;
  const formation = FormationSchema.parse(read(`formations/${p.formation}.json`));
  return {
    offense: lineup(standardTeam('HOME'), offenseSlots(formation, p.personnel)),
    defense: lineup(standardTeam('AWAY'), defenseSlots(fronts.find((f) => f.id === dc.front)!)),
    alignment: formation.variants[p.personnel]!,
    play: p,
    call: dc,
    roles,
    routes,
    balance,
    rng: createRng(seed, 'coverage-test'),
    situation,
    mods: [],
    ...over,
  };
}

const runOf = (runs: readonly CoveredRun[], slot: string) => runs.find((r) => r.slot === slot)!;
const coverage = (playId: string, c: DefCall | string, seed = 1n) =>
  resolveCoverage(input(playId, c, seed));

describe('catch cell (§4.2)', () => {
  it('starts at the alignment column and moves by the route', () => {
    assert.equal(catchCell('WL', route('SLANT')), 'SL-S');
    assert.equal(catchCell('WL', route('GO')), 'WL-D');
    assert.equal(catchCell('SL', route('CORNER')), 'WL-D');
    assert.equal(catchCell('WR', route('OUT')), 'WR-I');
    assert.equal(catchCell('WR', route('COMEBACK')), 'WR-I');
    assert.equal(catchCell('SL', route('DRAG')), 'SR-S');
    assert.equal(catchCell('WL', route('DRAG')), 'MD-S');
    assert.equal(catchCell('BF', route('CHECK')), 'MD-S');
    assert.equal(catchCell('BF', route('FLAT')), 'WR-S');
    assert.equal(catchCell('INLINE_R', route('SEAM')), 'SR-D');
    assert.equal(catchCell('INLINE_L', route('CROSS')), 'SR-I');
    assert.equal(catchCell('WL', route('CROSS')), 'WR-I');
    assert.equal(catchCell('SR', route('FLAT')), 'WR-S');
    assert.equal(catchCell('SL', route('BUBBLE')), 'BF');
  });

  it('uses the route class for the depth band (seams and corners are deep)', () => {
    assert.equal(catchCell('SL', route('SEAM')), 'SL-D');
    assert.equal(catchCell('SL', route('CURL')), 'SL-I');
    assert.equal(catchCell('SL', route('HITCH')), 'SL-S');
  });
});

describe('responsibility by cell (§6.5.1)', () => {
  it('places the template on its side', () => {
    const left = respCells(role('D3'), 'L');
    assert.equal(left.get('WL-D'), 1.0);
    assert.equal(left.get('SL-D'), 0.5);
    assert.equal(left.get('WL-I'), 0.4);
    const right = respCells(role('D3'), 'R');
    assert.equal(right.get('WR-D'), 1.0);
    assert.equal(right.get('SR-D'), 0.5);
    assert.equal(right.get('WL-D'), undefined);
  });

  it('a middle role covers both sides the same', () => {
    const mid = respCells(role('D3M'), 'M');
    assert.equal(mid.get('MD-D'), 1.0);
    assert.equal(mid.get('SL-D'), 0.5);
    assert.equal(mid.get('SR-D'), 0.5);
    const hook = respCells(role('HK'), 'M');
    assert.equal(hook.get('SL-S'), 0.5);
    assert.equal(hook.get('SR-S'), 0.5);
    assert.equal(hook.get('MD-I'), 0.6);
  });

  it('lists the zone defenders of a call', () => {
    const z = zoneDefenders(call('NICKEL_C3'), roles, input('SG_FOUR_VERTS', 'NICKEL_C3').defense);
    assert.deepEqual(
      z.map((d) => `${d.slot}:${d.roleId}`),
      ['ILB_L:HK', 'ILB_R:HK', 'CB1:D3', 'CB2:D3', 'CB3:CF', 'FS:D3M', 'SS:CF'],
    );
  });
});

describe('attention and quality (§6.5.3)', () => {
  const lb = standardTeam('AWAY').players.find((p) => p.position === 'ILB')!;
  const ctx = { balance, rng: createRng(1n, 'x'), situation, mods: [] };

  it('pattern match and zone quality at 70', () => {
    close(patternMatch(lb, 'MLB', ctx), 0.2, 1e-12);
    close(zoneQuality(lb, 'MLB', ctx), 0.88, 1e-12);
    const elite: PlayerSnapshot = { ...lb, attrs: { ...lb.attrs, ZCV: 99, PRC: 99 } };
    close(patternMatch(elite, 'MLB', ctx), balance.zone.patternMax, 1e-12);
  });

  it('the home defense reads better (+homeMental PRC); a neutral site has no home team', () => {
    const home = { ...ctx, situation: { offenseHome: false, clutch: false } };
    close(patternMatch(lb, 'MLB', home), 0.2 + balance.eff.homeMental / 2 / balance.zone.patternScale, 1e-12);
  });

  it('splits attention among receivers in the area at the same time', () => {
    const d = { resp: respCells(role('D3M'), 'M') };
    const seams = [
      { slot: 'SL', cell: 'SL-D', readyTime: 2.0 },
      { slot: 'Y', cell: 'SR-D', readyTime: 2.0 },
    ] as const;
    assert.equal(attentionShare(d, seams[0], seams, balance), 0.5);
    assert.equal(attentionShare(d, seams[0], [seams[0]], balance), 1);
    const late = [seams[0], { ...seams[1], readyTime: 2.9 }] as const;
    assert.equal(attentionShare(d, late[0], late, balance), 1, 'more than flowWindow apart');
    const outside = { slot: 'X', cell: 'WL-S', readyTime: 2.0 } as const;
    assert.equal(attentionShare(d, outside, [...seams, outside], balance), 1, 'not in the area');
  });
});

describe('zone separation (§6.5.4)', () => {
  const wr = standardTeam('HOME').players.find((p) => p.id === 'HOME-WR1')!;
  const lb = standardTeam('AWAY').players.find((p) => p.id === 'AWAY-ILB1')!;
  const sep = (load: number, over: Record<string, unknown> = {}, n = 3000) =>
    mean(
      Array.from(
        { length: n },
        (_, i) =>
          zoneSeparation({
            receiver: wr,
            receiverSlot: 'X',
            route: route('HITCH'),
            load,
            near: [],
            balance,
            rng: createRng(BigInt(i), 'zs'),
            situation,
            mods: [],
            ...over,
          }).sepReady,
      ),
    );
  const bonus = route('HITCH').zoneBonus!;

  it('Z0 - Z1 * load, plus the route bonus, load capped at maxLoad', () => {
    close(sep(0), balance.zone.Z0 + bonus, 0.03, 'hole');
    close(sep(1), balance.zone.Z0 - balance.zone.Z1 + bonus, 0.03, 'load 1');
    close(sep(5) - sep(balance.zone.maxLoad), 0, 1e-9, 'cap');
  });

  it('route running and awareness against the nearby defenders', () => {
    close(
      sep(0, { receiver: { ...wr, attrs: { ...wr.attrs, SRR: 90 } } }) - sep(0),
      balance.zone.k_rr * 20,
      1e-9,
    );
    const smart: PlayerSnapshot = { ...lb, attrs: { ...lb.attrs, PRC: 90 } };
    close(
      sep(0, { near: [{ player: smart, slot: 'MLB' }] }) - sep(0),
      -balance.zone.k_awr * 20,
      1e-9,
    );
  });

  it('ADD_SEP from the receiver and the nearby defenders', () => {
    const mods: ActiveModifier[] = [
      {
        playerId: wr.id,
        abilityId: 'A',
        hook: 'ROUTE_SEP',
        modifier: { op: 'ADD_SEP', value: 0.5 },
      },
      {
        playerId: lb.id,
        abilityId: 'B',
        hook: 'ROUTE_SEP',
        modifier: { op: 'ADD_SEP', value: -0.3 },
      },
    ];
    close(
      sep(0, { mods, near: [{ player: lb, slot: 'MLB' }] }) -
        sep(0, { near: [{ player: lb, slot: 'MLB' }] }),
      0.2,
      1e-9,
    );
  });

  it('closes at sep.driftZone per second', () => {
    const run = zoneSeparation({
      receiver: wr,
      receiverSlot: 'X',
      route: route('HITCH'),
      load: 0.5,
      near: [],
      balance,
      rng: createRng(1n, 'd'),
      situation,
      mods: [],
    });
    close(separationAt(run, run.readyTime + 1), run.sepReady + balance.sep.driftZone, 1e-12);
  });
});

describe('defending the sticks on 3rd and 4th down (§6.5.6, T1-24b)', () => {
  const K = balance.stick;
  const sep = (toGo: number | undefined, id = 'HITCH') =>
    zoneSeparation({
      receiver: standardTeam('HOME').players.find((p) => p.id === 'HOME-WR1')!,
      receiverSlot: 'X',
      route: route(id),
      load: 0.5,
      near: [],
      balance,
      rng: createRng(7n, 'stick'),
      situation,
      mods: [],
      ...(toGo !== undefined ? { toGo } : {}),
    }).sepReady;

  it('applies from stick.minDown with at least stick.minDistance to go', () => {
    assert.equal(stickToGo(balance, K.minDown - 1, 10), undefined);
    assert.equal(stickToGo(balance, K.minDown, K.minDistance - 1), undefined);
    assert.equal(stickToGo(balance, K.minDown, 8), 8);
    assert.equal(stickToGo(balance, 4, 12), 12);
  });

  it('routes caught near the marker lose stick.sepPenalty; others do not', () => {
    const d = route('HITCH').depth;
    close(sep(undefined) - sep(d), K.sepPenalty, 1e-9, 'at the marker');
    close(sep(undefined) - sep(d + K.markerWindow), K.sepPenalty, 1e-9, 'window edge');
    close(sep(undefined) - sep(d + K.markerWindow + 2), 0, 1e-9, 'well short of the marker');
    close(sep(undefined) - sep(Math.max(0, d - K.markerWindow - 2)), 0, 1e-9, 'past the marker');
  });
});

describe('matchups come from the mechanism (§6.11)', () => {
  it('Four Verticals: the seams are more open against Cover 3 than Cover 4', () => {
    const c3 = runOf(coverage('SG_FOUR_VERTS', 'NICKEL_C3').runs, 'SL');
    const c4 = runOf(coverage('SG_FOUR_VERTS', 'NICKEL_C4').runs, 'SL');
    close(c3.load!, 0.528, 1e-9, 'C3 load');
    close(c4.load!, 1.144, 1e-9, 'C4 load');
  });

  it('Smash: the corner is more open against Cover 2 than Cover 3', () => {
    const c2 = runOf(coverage('SG_DBL_SMASH', 'NICKEL_C2').runs, 'SL');
    const c3 = runOf(coverage('SG_DBL_SMASH', 'NICKEL_C3').runs, 'SL');
    assert.ok(c2.load! < c3.load!, `${c2.load} < ${c3.load}`);
  });

  it('Flood: the out is more open against Cover 3 than Cover 2', () => {
    const c3 = runOf(coverage('TRIPS_FLOOD', 'NICKEL_C3').runs, 'Y');
    const c2 = runOf(coverage('TRIPS_FLOOD', 'NICKEL_C2').runs, 'Y');
    assert.ok(c3.load! < c2.load!, `${c3.load} < ${c2.load}`);
  });
});

describe('the coverage of a whole play', () => {
  it('zone coverages put every route runner in zone', () => {
    const r = coverage('SG_FOUR_VERTS', 'NICKEL_C3');
    assert.deepEqual(
      r.runs.map((x) => x.slot),
      ['RB', 'X', 'Z', 'SL', 'Y'],
    );
    assert.ok(r.runs.every((x) => x.coverage === 'ZONE' && x.load !== null));
  });

  it('Cover 1: man underneath, the free safety helps on deep routes in his zone', () => {
    const r = coverage('SG_FOUR_VERTS', 'BASE43_C1_BLITZ');
    assert.ok(r.runs.every((x) => x.coverage === 'MAN'));
    close(runOf(r.runs, 'SL').help, balance.man.deepHelp * 0.5 * 0.88, 1e-9, 'seam help');
    close(runOf(r.runs, 'X').help, 0, 1e-12, 'go outside the FS zone');
  });

  it('Cover 1 robber: the robber helps on intermediate routes', () => {
    const r = coverage('SG_DIG', 'NICKEL_C1_ROBBER');
    close(runOf(r.runs, 'X').help, balance.man.robberHelp * 1.0 * 0.88, 1e-9, 'dig in the hole');
    close(runOf(r.runs, 'SL').help, balance.man.robberHelp * 0.4 * 0.88, 1e-9, 'curl');
    close(runOf(r.runs, 'Z').help, balance.man.deepHelp * 0.5 * 0.88, 1e-9, 'post: deep help');
  });

  it('a receiver nobody covers in man meets a nearby zone, or is wide open', () => {
    const base = call('NICKEL_C1_ROBBER');
    const fourMan: DefCall = {
      ...base,
      assignments: { ...base.assignments, ILB_L: { role: 'RUSH' } },
    };
    const y = runOf(coverage('SG_DIG', fourMan).runs, 'Y');
    assert.equal(y.coverage, 'ZONE');
    assert.equal(y.defenderId, 'AWAY-S2'); // the robber (SS slot)
    const open = runOf(coverage('EMPTY_FOUR_VERTS', 'GL_C0_ALL_OUT').runs, 'S3');
    assert.equal(open.coverage, 'OPEN');
    assert.equal(open.sepReady, balance.man.uncovered);
  });

  it('screens are listed apart (no separation)', () => {
    const r = coverage('SG_BUBBLE', 'NICKEL_C3');
    assert.deepEqual(r.screens, ['SL']);
    assert.ok(!r.runs.some((x) => x.slot === 'SL'));
  });

  it('is reproducible', () => {
    assert.deepEqual(
      coverage('SG_MESH', 'BASE43_C1_BLITZ', 5n),
      coverage('SG_MESH', 'BASE43_C1_BLITZ', 5n),
    );
    assert.notDeepEqual(
      coverage('SG_MESH', 'BASE43_C1_BLITZ', 5n),
      coverage('SG_MESH', 'BASE43_C1_BLITZ', 6n),
    );
  });
});
