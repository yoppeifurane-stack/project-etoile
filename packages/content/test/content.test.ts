/**
 * Validates the bundled MVP content under <repo>/content against the schemas.
 * Cross-file references are checked by tools/content-lint (T0-07).
 * @see docs/03_football_engine.md §16, docs/08_data_model.md §12
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import type { z } from 'zod';
import {
  BalanceSchema,
  CoveragesFileSchema,
  DefCallSchema,
  FormationSchema,
  OffPlaySchema,
  FrontsFileSchema,
  RoutesFileSchema,
  RuleSetSchema,
  RunConceptsFileSchema,
  checkContentRefs,
  type ContentPack,
  type DefCall,
  type OffPlay,
  type PlayFamily,
} from '../src/index.ts';

const contentDir = new URL('../../../content/', import.meta.url);

function load<T extends z.ZodType>(schema: T, rel: string): z.infer<T> {
  const raw: unknown = JSON.parse(readFileSync(new URL(rel, contentDir), 'utf8'));
  const r = schema.safeParse(raw);
  assert.ok(r.success, r.success ? '' : `${rel}: ${JSON.stringify(r.error.issues, null, 2)}`);
  return r.data;
}

const ids = (items: readonly { id: string }[]) => items.map((i) => i.id).sort();

describe('content/rules.json and balance.json', () => {
  it('pass their schemas', () => {
    load(RuleSetSchema, 'rules.json');
    load(BalanceSchema, 'balance.json');
  });
});

describe('content/formations (docs/03 §3.4)', () => {
  const files = readdirSync(new URL('formations/', contentDir))
    .filter((f) => f.endsWith('.json'))
    .sort();

  it('has the 13 formations (7 MVP + 6 of T7-06), one file each, named after the id', () => {
    const loaded = files.map((f) => [f, load(FormationSchema, `formations/${f}`)] as const);
    for (const [file, f] of loaded) assert.equal(file, `${f.id}.json`);
    assert.deepEqual(ids(loaded.map(([, f]) => f)), [
      'BUNCH',
      'DOUBLES',
      'EMPTY',
      'GOAL_LINE',
      'HEAVY',
      'I_FORM',
      'I_TIGHT',
      'PISTOL',
      'PISTOL_ACE',
      'SHOTGUN',
      'SINGLEBACK',
      'SPREAD',
      'TRIPS',
    ]);
  });

  it('supports the personnel listed in the design doc', () => {
    const want: Record<string, string[]> = {
      I_FORM: ['21'],
      SINGLEBACK: ['11', '12'],
      SHOTGUN: ['11'],
      PISTOL: ['11'],
      TRIPS: ['11'],
      EMPTY: ['00', '10'],
      GOAL_LINE: ['13', '22'],
      DOUBLES: ['11'],
      SPREAD: ['10'],
      BUNCH: ['11'],
      HEAVY: ['13'],
      PISTOL_ACE: ['12'],
      I_TIGHT: ['22'],
    };
    for (const f of files) {
      const formation = load(FormationSchema, `formations/${f}`);
      assert.deepEqual(Object.keys(formation.variants).sort(), want[formation.id], formation.id);
    }
  });
});

describe('content/fronts.json (docs/03 §3.5)', () => {
  it('has the 7 fronts (5 MVP + 2 of T7-06) with the documented box counts', () => {
    const { fronts } = load(FrontsFileSchema, 'fronts.json');
    const box = Object.fromEntries(fronts.map((f) => [f.id, f.box]));
    assert.deepEqual(box, {
      BASE_43: 7,
      BASE_34: 7,
      NICKEL: 6,
      DIME: 5,
      GOAL_LINE_D: 8,
      NICKEL_335: 6,
      BEAR: 8,
    });
    const alt = Object.fromEntries(fronts.map((f) => [f.id, f.alternateOf ?? []]));
    assert.deepEqual(alt.NICKEL_335, ['NICKEL']);
    assert.deepEqual(alt.BEAR, ['BASE_43', 'BASE_34']);
  });

  it('gives every box defender a distinct run-fit gap', () => {
    const { fronts } = load(FrontsFileSchema, 'fronts.json');
    for (const f of fronts) {
      const fits = f.slots.filter((s) => s.inBox).map((s) => s.fit && `${s.fit.side}-${s.fit.gap}`);
      assert.ok(fits.every(Boolean), `${f.id}: box defender without a fit`);
      assert.equal(new Set(fits).size, fits.length, `${f.id}: two defenders fit the same gap`);
      assert.ok(
        f.slots.filter((s) => !s.inBox).every((s) => !s.fit),
        `${f.id}: fit outside the box`,
      );
    }
  });
});

describe('content/routes.json (docs/03 §6.1)', () => {
  it('has the 25 routes of the table (19 MVP + 6 of T7-06)', () => {
    const { routes } = load(RoutesFileSchema, 'routes.json');
    assert.deepEqual(ids(routes), [
      'ARROW',
      'BUBBLE',
      'CHECK',
      'COMEBACK',
      'CORNER',
      'CROSS',
      'CURL',
      'DIG',
      'DRAG',
      'FLAT',
      'GO',
      'HITCH',
      'OUT',
      'POST',
      'POST_CORNER',
      'QUICK_OUT',
      'SAIL',
      'SCREEN',
      'SEAM',
      'SHALLOW',
      'SLANT',
      'STICK',
      'TUNNEL',
      'WHEEL',
      'WHIP',
    ]);
  });

  it('only DRAG is a rub route and only GO has a catch-depth range', () => {
    const { routes } = load(RoutesFileSchema, 'routes.json');
    assert.deepEqual(
      routes.filter((r) => r.isRub).map((r) => r.id),
      ['DRAG'],
    );
    const go = routes.find((r) => r.id === 'GO');
    assert.deepEqual(go?.catchDepth, { min: 25, max: 40 });
  });

  it('bubble screens are blocked by receivers only; the RB screen by 3 linemen (T1-11), the tunnel by 2', () => {
    const { routes } = load(RoutesFileSchema, 'routes.json');
    assert.deepEqual(
      routes.filter((r) => r.class === 'SCREEN').map((r) => [r.id, r.screenOl]),
      [
        ['BUBBLE', 0],
        ['SCREEN', 3],
        ['TUNNEL', 2],
      ],
    );
  });
});

describe('content/coverages.json (docs/03 §6.5)', () => {
  it('has the 10 coverages (7 MVP + Tampa 2, Cover 6 and Drop 8 of T7-06)', () => {
    const { coverages } = load(CoveragesFileSchema, 'coverages.json');
    assert.deepEqual(ids(coverages), [
      'C0',
      'C1',
      'C2',
      'C2M',
      'C2T',
      'C3',
      'C3D',
      'C4',
      'C6',
      'FZ3',
    ]);
  });

  it('accounts for 11 players: rush + zones (+ man defenders)', () => {
    const { coverages } = load(CoveragesFileSchema, 'coverages.json');
    for (const c of coverages) {
      const n = c.typicalRush.min + c.zones.length;
      if (c.under === 'ZONE') assert.equal(n, 11, c.id);
      else assert.ok(c.typicalRush.max + c.zones.length <= 11, c.id);
    }
  });
});

describe('content/run_concepts.json (docs/03 §7.1, §7.4)', () => {
  it('has the 11 concepts (7 MVP + 4 of T7-06) with lane base values', () => {
    const { concepts } = load(RunConceptsFileSchema, 'run_concepts.json');
    assert.deepEqual(ids(concepts), [
      'COUNTER',
      'DRAW',
      'DUO',
      'IZ',
      'OZ',
      'POWER',
      'SNEAK',
      'STRETCH',
      'TOSS',
      'TRAP',
      'ZONE_READ',
    ]);
    const iz = concepts.find((c) => c.id === 'IZ');
    assert.deepEqual(iz?.laneBase, { main: 0.3, bounce: -0.2, cutback: 0.0 });
  });
});

function loadDir<T extends z.ZodType>(schema: T, dir: string): z.infer<T>[] {
  return readdirSync(new URL(`${dir}/`, contentDir))
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const item = load(schema, `${dir}/${f}`) as { id: string };
      assert.equal(f, `${item.id}.json`, `${dir}/${f}: file name must be the id`);
      return item as z.infer<T>;
    });
}

function loadPack(): ContentPack {
  const cov = load(CoveragesFileSchema, 'coverages.json');
  return {
    formations: loadDir(FormationSchema, 'formations'),
    fronts: load(FrontsFileSchema, 'fronts.json').fronts,
    routes: load(RoutesFileSchema, 'routes.json').routes,
    roles: cov.roles,
    coverages: cov.coverages,
    runConcepts: load(RunConceptsFileSchema, 'run_concepts.json').concepts,
    offPlays: loadDir(OffPlaySchema, 'plays/offense') as OffPlay[],
    defCalls: loadDir(DefCallSchema, 'plays/defense') as DefCall[],
  };
}

describe('content/plays (docs/03 §16)', () => {
  const pack = loadPack();

  it('has about 90 offensive plays and about 45 defensive calls (T7-06)', () => {
    assert.ok(pack.offPlays.length >= 85 && pack.offPlays.length <= 95, `${pack.offPlays.length}`);
    assert.ok(pack.defCalls.length >= 40 && pack.defCalls.length <= 50, `${pack.defCalls.length}`);
    for (const f of pack.fronts)
      assert.ok(pack.defCalls.filter((d) => d.front === f.id).length >= 2, f.id);
  });

  it('is consistent across files (formations, routes, fronts, coverages, rush counts)', () => {
    assert.deepEqual(checkContentRefs(pack), []);
  });

  it('includes the concepts of docs/03 §6.11', () => {
    const ids = new Set(pack.offPlays.map((p) => p.id));
    for (const id of [
      'SG_FOUR_VERTS',
      'SG_DBL_SMASH',
      'TRIPS_FLOOD',
      'SG_MESH',
      'SG_QUICK_SLANT',
      'SG_BUBBLE',
      'I_FORM_RB_SCREEN',
      'I_FORM_PA_POST',
    ]) {
      assert.ok(ids.has(id), id);
    }
    const concepts = new Set(pack.offPlays.flatMap((p) => (p.run ? [p.run.concept] : [])));
    for (const c of ['IZ', 'OZ', 'POWER', 'COUNTER', 'DRAW', 'TOSS', 'SNEAK'])
      assert.ok(concepts.has(c), c);
  });

  it('uses every family of docs/03 §11.2', () => {
    const families = new Set(pack.offPlays.map((p) => p.family));
    assert.equal(families.size, 8);
  });

  it('gives every formation a fitting family for each down and distance (docs/03 §11.2)', () => {
    // SITUATION_FIT excerpt of docs/03 §11.2 (keep in sync when the table changes).
    const FIT: Record<PlayFamily, number[]> = {
      // columns in BUCKETS order
      RUN_INSIDE: [1.0, 1.4, 0.6, 1.5, 0.5, 0.2, 0.25],
      RUN_OUTSIDE: [1.0, 1.0, 0.6, 0.8, 0.4, 0.2, 0.2],
      QUICK: [0.8, 0.9, 1.0, 1.0, 1.4, 0.8, 0.5],
      INTERMEDIATE: [1.0, 0.9, 1.3, 0.6, 1.2, 1.4, 1.0],
      DEEP_SHOT: [0.9, 1.4, 0.8, 0.4, 0.6, 1.0, 1.2],
      SCREEN: [0.7, 0.5, 1.3, 0.2, 0.6, 1.0, 1.4],
      PLAY_ACTION: [1.3, 1.5, 0.5, 0.6, 0.3, 0.2, 0.1],
      DRAW: [0.5, 0.5, 1.1, 0.3, 0.6, 0.9, 1.3],
    };
    const BUCKETS = ['1_10', '2_SHORT', '2_LONG', '3_SHORT', '3_MED', '3_LONG', '3_XLONG'];
    // Goal Line is only used at the goal line, where the distance is short.
    const ONLY: Record<string, string[]> = { GOAL_LINE: ['2_SHORT', '3_SHORT'] };
    for (const f of pack.formations) {
      const families = pack.offPlays.filter((p) => p.formation === f.id).map((p) => p.family);
      BUCKETS.forEach((bucket, i) => {
        if (ONLY[f.id] && !ONLY[f.id]!.includes(bucket)) return;
        assert.ok(
          families.some((fam) => FIT[fam][i]! >= 1.0),
          `${f.id} has no family with fit >= 1.0 on ${bucket} (has ${families.join(', ')})`,
        );
      });
    }
  });

  it('decides the Cover 1 robber per call (some with, some without)', () => {
    const c1 = pack.defCalls.filter((d) => d.coverage === 'C1');
    const hasRobber = (d: DefCall) => Object.values(d.assignments).some((a) => a.role === 'ROB');
    assert.ok(c1.some(hasRobber) && !c1.every(hasRobber));
  });

  it('gives every front at least two calls', () => {
    for (const f of pack.fronts) {
      assert.ok(pack.defCalls.filter((d) => d.front === f.id).length >= 2, f.id);
    }
  });
});
