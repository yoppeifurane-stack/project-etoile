import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { rosterGroup } from '@etoile/content';
import { createRng } from '@etoile/engine';
import {
  frontDecline,
  frontGrade,
  frontGrowth,
  frontResign,
  gmCutdown,
  gmEyeSd,
  gmFaBid,
  gmFaScore,
  gmMode,
  gmPayrollShare,
  gmProfile,
  gmResign,
  groupRank,
  nextGmCycle,
  type GmCycle,
  type GmPlayer,
} from '../src/index.ts';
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
  it('cutdown: the ones always kept stay, whatever their OVR, inside 46 and the minimums (T7-16)', () => {
    const weak: GmPlayer[] = [
      { id: 900, position: 'P', ovr: 30, age: 20 },
      { id: 901, position: 'DT', ovr: 31, age: 20 },
    ];
    const extra: GmPlayer[] = Array.from({ length: 12 }, (_, i) => ({ id: 100 + i, position: i % 2 ? 'WR' : 'CB', ovr: 50 + i, age: 22 + (i % 6) }));
    const r = roster([...extra, ...weak]);
    assert.ok(!gmCutdown(r, 'MIDDLE', eco).keep.includes(900));
    const c = gmCutdown(r, 'MIDDLE', eco, eco.roster.max, 0, new Set([900, 901]));
    assert.ok(c.keep.includes(900) && c.keep.includes(901));
    assert.equal(c.keep.length, eco.roster.max);
    const kept = r.filter((p) => c.keep.includes(p.id));
    for (const [g, n] of Object.entries(eco.roster.minimum)) assert.ok(kept.filter((p) => rosterGroup(p.position) === g).length >= n, g);
  });
});

describe('AI GM colours and cycle (T4-15, ADR-007)', () => {
  it('profile: personality fixes the style, the rest by lot; acumen in −1..1; deterministic', () => {
    const a = gmProfile('POWERHOUSE', createRng(1n, 'gm-A'), eco);
    assert.equal(a.style, 'FA');
    assert.deepEqual(gmProfile('POWERHOUSE', createRng(1n, 'gm-A'), eco), a);
    assert.equal(gmProfile('REBUILD', createRng(1n, 'gm-B'), eco).style, 'DRAFT');
    const styles = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const p = gmProfile('BALANCED', createRng(BigInt(i), 'gm'), eco);
      styles.add(p.style);
      assert.ok(p.acumen >= -1 && p.acumen <= 1);
    }
    assert.deepEqual([...styles].sort(), ['BALANCED', 'DRAFT', 'FA']);
  });

  it('eye: the best GM misjudges least, more so in its own market', () => {
    const E = eco.gm.profile.eye;
    assert.equal(gmEyeSd({ style: 'BALANCED', acumen: 1 }, 'FA', eco), E.best);
    assert.equal(gmEyeSd({ style: 'BALANCED', acumen: -1 }, 'DRAFT', eco), E.worst);
    assert.ok(gmEyeSd({ style: 'DRAFT', acumen: 0 }, 'DRAFT', eco) < gmEyeSd({ style: 'DRAFT', acumen: 0 }, 'FA', eco));
  });

  it('payroll and FA offers: a contender spends more than a rebuilding club; FA-led over draft-led', () => {
    assert.ok(gmPayrollShare('CONTEND', 'FA', eco) > gmPayrollShare('REBUILD', 'DRAFT', eco));
    assert.ok(gmPayrollShare('CONTEND', 'FA', eco) <= 1);
    assert.ok(gmFaBid('CONTEND', 'FA', eco) > gmFaBid('REBUILD', 'BALANCED', eco));
    assert.ok(gmFaBid('MIDDLE', 'FA', eco) > gmFaBid('MIDDLE', 'DRAFT', eco));
  });

  it('cycle: a contender keeps its window while winning, then rebuilds when old; a rebuild lasts and opens', () => {
    const C = eco.gm.cycle;
    const s = (winShare: number, startersAge: number, year: number) => ({ winShare, startersAge, year });
    const c0: GmCycle = { mode: 'CONTEND', since: 2030 };
    assert.equal(nextGmCycle(c0, s(0.6, 27, 2031), eco), c0);
    assert.equal(nextGmCycle(c0, s(0.6, 27, 2030 + C.contend.maxYears), eco).mode, 'MIDDLE');
    assert.deepEqual(nextGmCycle(c0, s(0.6, C.oldAge, 2031), eco), { mode: 'REBUILD', since: 2031 });
    assert.equal(nextGmCycle(c0, s(0.3, 27, 2031), eco).mode, 'REBUILD');
    const r0: GmCycle = { mode: 'REBUILD', since: 2030 };
    assert.equal(nextGmCycle(r0, s(0.8, 24, 2030 + C.rebuild.minYears - 1), eco), r0);
    assert.equal(nextGmCycle(r0, s(C.rebuild.win, 27, 2030 + C.rebuild.minYears), eco).mode, 'CONTEND');
    assert.equal(nextGmCycle(r0, s(C.rebuild.middle, 28, 2030 + C.rebuild.minYears), eco).mode, 'MIDDLE');
    assert.equal(nextGmCycle(r0, s(0.3, 28, 2030 + C.rebuild.minYears), eco), r0);
    assert.equal(nextGmCycle(r0, s(0.3, 28, 2030 + C.rebuild.maxYears), eco).mode, 'MIDDLE');
    const m0: GmCycle = { mode: 'MIDDLE', since: 2030 };
    assert.equal(nextGmCycle(m0, s(0.6, 27, 2031), eco).mode, 'CONTEND');
    assert.equal(nextGmCycle(m0, s(0.3, 27, 2031), eco).mode, 'REBUILD');
    assert.equal(nextGmCycle(m0, s(0.5, 27, 2031), eco), m0);
    assert.equal(nextGmCycle(undefined, s(0.7, 27, 2031), eco).mode, 'CONTEND');
  });
});

describe('the front office (D-21, T6-02)', () => {
  const eco = content().economy;
  const good = { style: 'BALANCED' as const, acumen: 1 };
  const poor = { style: 'BALANCED' as const, acumen: -1 };
  const avg = { style: 'BALANCED' as const, acumen: 0 };
  it('a good front develops faster, keeps its players for less, slows the decline and uses more of the cap', () => {
    assert.ok(frontGrowth(good, eco) > frontGrowth(avg, eco) && frontGrowth(avg, eco) > frontGrowth(poor, eco));
    assert.equal(frontGrowth(avg, eco), 1);
    assert.ok(frontResign(good, eco) < 1 && frontResign(poor, eco) > 1);
    assert.ok(frontDecline(good, eco) < 1 && frontDecline(poor, eco) > 1 && frontDecline(good, eco) >= 0);
    assert.ok(gmPayrollShare('MIDDLE', 'BALANCED', eco, 1) > gmPayrollShare('MIDDLE', 'BALANCED', eco, -1));
    assert.ok(gmPayrollShare('CONTEND', 'FA', eco, 1) <= 1);
  });
  it('the grade the league sees', () => {
    assert.deepEqual([1, 0.4, 0, -0.4, -1].map(frontGrade), ['S', 'A', 'B', 'C', 'D']);
  });
});
