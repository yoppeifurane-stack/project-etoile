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
  FormationSchema,
  FrontsFileSchema,
  RoutesFileSchema,
  RuleSetSchema,
  RunConceptsFileSchema,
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

  it('has the 7 MVP formations, one file each, named after the id', () => {
    const loaded = files.map((f) => [f, load(FormationSchema, `formations/${f}`)] as const);
    for (const [file, f] of loaded) assert.equal(file, `${f.id}.json`);
    assert.deepEqual(ids(loaded.map(([, f]) => f)), [
      'EMPTY',
      'GOAL_LINE',
      'I_FORM',
      'PISTOL',
      'SHOTGUN',
      'SINGLEBACK',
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
    };
    for (const f of files) {
      const formation = load(FormationSchema, `formations/${f}`);
      assert.deepEqual(Object.keys(formation.variants).sort(), want[formation.id], formation.id);
    }
  });
});

describe('content/fronts.json (docs/03 §3.5)', () => {
  it('has the 5 MVP fronts with the documented box counts', () => {
    const { fronts } = load(FrontsFileSchema, 'fronts.json');
    const box = Object.fromEntries(fronts.map((f) => [f.id, f.box]));
    assert.deepEqual(box, { BASE_43: 7, BASE_34: 7, NICKEL: 6, DIME: 5, GOAL_LINE_D: 8 });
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
  it('has the 19 routes of the table', () => {
    const { routes } = load(RoutesFileSchema, 'routes.json');
    assert.deepEqual(ids(routes), [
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
      'QUICK_OUT',
      'SCREEN',
      'SEAM',
      'SLANT',
      'STICK',
      'WHEEL',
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
});

describe('content/coverages.json (docs/03 §6.5)', () => {
  it('has the 7 MVP coverages', () => {
    const { coverages } = load(CoveragesFileSchema, 'coverages.json');
    assert.deepEqual(ids(coverages), ['C0', 'C1', 'C2', 'C2M', 'C3', 'C4', 'FZ3']);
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
  it('has the 7 MVP concepts with lane base values', () => {
    const { concepts } = load(RunConceptsFileSchema, 'run_concepts.json');
    assert.deepEqual(ids(concepts), ['COUNTER', 'DRAW', 'IZ', 'OZ', 'POWER', 'SNEAK', 'TOSS']);
    const iz = concepts.find((c) => c.id === 'IZ');
    assert.deepEqual(iz?.laneBase, { main: 0.3, bounce: -0.2, cutback: 0.0 });
  });
});
