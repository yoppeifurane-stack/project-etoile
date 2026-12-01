/**
 * The KPI aggregation shared by calibrate and sensitivity (docs/03 §14.1; T1-23).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CommentarySchema } from '@etoile/content';
import {
  addMatchKpis,
  emptyKpiTotals,
  KPI_TARGETS,
  kpiRows,
  simulateMatch,
  standardTeam,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const { pack, balance, rules } = content();
const commentary = CommentarySchema.parse(
  JSON.parse(
    readFileSync(new URL('../../../../content/commentary.ja.json', import.meta.url), 'utf8'),
  ),
);
const matches = [11n, 12n, 13n].map((seed) =>
  simulateMatch({
    seed,
    rules,
    balance,
    commentary,
    content: pack,
    home: standardTeam('HOME'),
    away: standardTeam('AWAY'),
    options: { playoff: false },
  }),
);

describe('KPIs (docs/03 §14.1)', () => {
  it('has the twenty KPIs of §14.1 with their target ranges', () => {
    assert.equal(KPI_TARGETS.length, 20);
    const points = KPI_TARGETS.find((k) => k.id === 'points')!;
    assert.deepEqual([points.min, points.max], [20, 24]);
    const ot = KPI_TARGETS.find((k) => k.id === 'overtimePct')!;
    assert.deepEqual([ot.min, ot.max], [4, 7]);
  });

  it('values come from the match boxes; inRange follows the target', () => {
    const t = emptyKpiTotals();
    for (const m of matches) addMatchKpis(t, m);
    const rows = kpiRows(t);
    const row = (id: string) => rows.find((r) => r.id === id)!;
    let att = 0;
    let comp = 0;
    let points = 0;
    for (const m of matches) {
      points += m.finalScore.home + m.finalScore.away;
      for (const b of [m.box.HOME, m.box.AWAY]) {
        att += b.passAttempts;
        comp += b.completions;
      }
    }
    assert.equal(t.matches, 3);
    assert.ok(Math.abs(row('points').value - points / 6) < 1e-9);
    assert.ok(Math.abs(row('completionPct').value - (100 * comp) / att) < 1e-9);
    for (const r of rows) assert.equal(r.inRange, r.value >= r.min && r.value <= r.max, r.id);
  });

  it('an empty total gives no numbers instead of throwing', () => {
    for (const r of kpiRows(emptyKpiTotals())) assert.ok(Number.isNaN(r.value) || r.value === 0);
  });
});
