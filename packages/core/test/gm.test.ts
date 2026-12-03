import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { rosterGroup } from '@etoile/content';
import { gmCutdown, gmFaScore, gmMode, gmResign, groupRank, type GmPlayer } from '../src/index.ts';
import { content } from './support/content.ts';

const eco = content().economy;

/** A roster of `n` per group's ideal, OVR descending inside the group. */
function roster(extra: GmPlayer[] = []): GmPlayer[] {
  const out: GmPlayer[] = [];
  let id = 1;
  const pos: Record<string, string> = { QB: 'QB', RB: 'RB', WR: 'WR', TE: 'TE', OL: 'OT', DL: 'DE', LB: 'ILB', CB: 'CB', S: 'S', K: 'K', P: 'P' };
  for (const [g, n] of Object.entries(eco.roster.ideal))
    for (let i = 0; i < n; i++) out.push({ id: id++, position: pos[g]!, ovr: 75 - i * 3, age: 24 + (i % 8) });
  return [...out, ...extra];
}

describe('AI GM (T4-09, docs/02 §7.6)', () => {
  it('mode: record, nudged by age', () => {
    assert.equal(gmMode(0.5, 27, eco), 'MIDDLE');
    assert.equal(gmMode(0.45, 29.5, eco), 'MIDDLE');
    assert.equal(gmMode(0.5, 29.5, eco), 'CONTEND');
    assert.equal(gmMode(0.4, 24, eco), 'REBUILD');
    assert.equal(gmMode(0.7, 24, eco), 'CONTEND');
  });

  it('re-signs the core even when pricey, lets the overpaid backup and the rebuild’s veteran go', () => {
    const r = roster();
    const qb1 = r.find((p) => p.position === 'QB')!;
    const qb2 = r.filter((p) => p.position === 'QB')[1]!;
    assert.equal(groupRank(qb1, r), 0);
    assert.equal(gmResign({ ...qb1, ask: 30, value: 22 }, r, 'MIDDLE', eco), true);
    assert.equal(gmResign({ ...qb2, ask: 4.5, value: 4 }, r, 'MIDDLE', eco), true);
    assert.equal(gmResign({ ...qb2, ask: 6, value: 4 }, r, 'MIDDLE', eco), false);
    assert.equal(gmResign({ ...qb2, age: 31, ask: 4, value: 4 }, r, 'REBUILD', eco), false);
    assert.equal(gmResign({ ...qb2, ovr: 50, ask: 1, value: 1 }, r, 'MIDDLE', eco), false);
  });

  it('FA: contenders like veterans, rebuilders youth', () => {
    const vet = { ovr: 72, age: 30 };
    const kid = { ovr: 70, age: 23 };
    assert.ok(gmFaScore(vet, 'CONTEND', eco) > gmFaScore(kid, 'CONTEND', eco));
    assert.ok(gmFaScore(kid, 'REBUILD', eco) > gmFaScore(vet, 'REBUILD', eco));
  });

  it('cutdown: 46, every minimum, the young extras to the practice squad (6)', () => {
    const extra: GmPlayer[] = Array.from({ length: 12 }, (_, i) => ({ id: 100 + i, position: i % 2 ? 'WR' : 'CB', ovr: 50 + i, age: 22 + (i % 6) }));
    const r = roster(extra);
    const c = gmCutdown(r, 'MIDDLE', eco);
    assert.equal(c.keep.length, eco.roster.max);
    assert.equal(c.keep.length + c.practice.length + c.release.length, r.length);
    assert.ok(c.practice.length <= eco.roster.practiceSquad);
    const kept = r.filter((p) => c.keep.includes(p.id));
    for (const [g, n] of Object.entries(eco.roster.minimum)) assert.ok(kept.filter((p) => rosterGroup(p.position) === g).length >= n, g);
    assert.ok(r.filter((p) => c.practice.includes(p.id)).every((p) => p.age <= eco.gm.practiceSquad.maxAge));
    assert.deepEqual(gmCutdown(r.slice(0, 40), 'MIDDLE', eco), { keep: gmCutdown(r.slice(0, 40), 'MIDDLE', eco).keep, practice: [], release: [] });
  });
});
