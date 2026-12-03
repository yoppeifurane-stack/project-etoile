/** The coach's recommendations (docs/06 §4.6; T3-08b). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { standardTeam, type TeamSnapshot } from '@etoile/engine';
import { planAdvice, type DefensePreview, type OffensePreview } from '../../src/index.ts';

const own = standardTeam('HOME');
const opp = standardTeam('AWAY');
const offense = (runPct: number): OffensePreview => ({
  runPct,
  families: [],
  passEarlyPct: 50,
  passThirdPct: 80,
});
const defense = (blitzPct: number, cov: Record<string, number>): DefensePreview => ({
  coverages: Object.entries(cov).map(([coverage, pct]) => ({ coverage, pct })),
  blitzPct,
  blitzThirdPct: blitzPct,
});
const ovrOf = (bonus: Record<string, number>) => (p: { id: string }) => 60 + (bonus[p.id] ?? 0);
const ids = (a: { id: string }[]) => a.map((x) => x.id);

describe('plan advice (T3-08b)', () => {
  it('a blitzing, single-high opponent: quick game, pass more, feature the best receiver', () => {
    const a = planAdvice({
      own,
      opponent: opp,
      oppOffense: offense(44),
      oppDefense: defense(30, { C1: 40, C3: 30, C2: 30 }),
      ovr: ovrOf({ 'HOME-WR2': 10 }),
    });
    assert.deepEqual(ids(a), ['QUICK_VS_BLITZ', 'PASS_VS_SINGLE_HIGH', 'FEATURE_BEST']);
    assert.equal(a[1]!.plan!.passRatio, (own.plan?.passRatio ?? 50) + 8);
    assert.deepEqual(a[2]!.plan!.featured, ['HOME-WR2']);
  });

  it('a two-high opponent with a star WR and a fast QB that runs a lot', () => {
    const fastQb: TeamSnapshot = {
      ...opp,
      players: opp.players.map((p) =>
        p.id === opp.depth.QB![0] ? { ...p, attrs: { ...p.attrs, SPD: 88 } } : p,
      ),
    };
    const a = planAdvice({
      own: { ...own, plan: { ...own.plan!, featured: ['HOME-WR1'] } },
      opponent: fastQb,
      oppOffense: offense(55),
      oppDefense: defense(10, { C2: 30, C4: 30, C3: 40 }),
      ovr: ovrOf({ 'AWAY-WR1': 8 }),
    });
    assert.deepEqual(ids(a), ['RUN_VS_TWO_HIGH', 'SHADOW_WR1', 'SPY_QB', 'SINGLE_HIGH_VS_RUN']);
    assert.equal(a[1]!.defensePlan!.cbShadow, 'AWAY-WR1');
    assert.ok(['ILB', 'OLB'].includes(own.players.find((p) => p.id === a[2]!.player)!.position));
  });

  it('nothing to say about an even opponent', () => {
    const a = planAdvice({
      own: { ...own, plan: { ...own.plan!, featured: ['HOME-WR1'] } },
      opponent: opp,
      oppOffense: offense(44),
      oppDefense: defense(15, { C3: 30, C2: 40, C1: 30 }),
      ovr: () => 60,
    });
    assert.deepEqual(a, []);
  });
});
