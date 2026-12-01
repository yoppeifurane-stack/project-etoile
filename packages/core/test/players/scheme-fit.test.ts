/**
 * Scheme fit (docs/04 §6.2, T2-02): how often the team's coach calls each family, and how well
 * the player's strengths match what those families ask for.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { flatAttrs, standardTeam, type PlayerSnapshot, type TeamSnapshot } from '@etoile/engine';
import { ovr, schemeFit, schemeUsage } from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const base = standardTeam('T');
const withPlan = (
  over: Partial<NonNullable<TeamSnapshot['plan']>>,
  def: Partial<NonNullable<TeamSnapshot['defensePlan']>> = {},
): TeamSnapshot => ({
  ...base,
  plan: {
    passRatio: 50,
    deepShots: 'STANDARD',
    aggression: 'STANDARD',
    featured: [],
    qbDiscretion: 'STANDARD',
    tempo: 'NORMAL',
    ...over,
  },
  defensePlan: {
    blitzRate: 0.22,
    coverageLean: 'BALANCED',
    shellLean: 'BALANCED',
    baseFront: 'BASE_43',
    ...def,
  },
});
const airRaid = withPlan({ passRatio: 68, deepShots: 'HIGH' });
const ground = withPlan({ passRatio: 32, deepShots: 'LOW' });
const player = (
  position: PlayerSnapshot['position'],
  over: Record<string, number>,
): PlayerSnapshot => ({
  ...base.players.find((p) => p.position === position)!,
  attrs: { ...flatAttrs(70), ...over },
});

describe('family usage (docs/04 §6.2)', () => {
  it('offense and defense each add up to 1; the same seed gives the same usage', () => {
    const u = schemeUsage(airRaid, c, 1n);
    const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum(u.offense) - 1) < 1e-9);
    assert.ok(Math.abs(sum(u.defense) - 1) < 1e-9);
    assert.deepEqual(schemeUsage(airRaid, c, 1n), u);
  });

  it('follows the game plan: passes and deep shots, man coverage, blitzes', () => {
    const a = schemeUsage(airRaid, c, 1n).offense;
    const g = schemeUsage(ground, c, 1n).offense;
    const runs = (u: Record<string, number>) =>
      (u.RUN_INSIDE ?? 0) + (u.RUN_OUTSIDE ?? 0) + (u.DRAW ?? 0);
    assert.ok(runs(g) > runs(a) + 0.15, `${runs(g)} vs ${runs(a)}`);
    assert.ok((a.DEEP_SHOT ?? 0) > (g.DEEP_SHOT ?? 0));
    const man = schemeUsage(withPlan({}, { coverageLean: 'MAN' }), c, 1n).defense;
    const zone = schemeUsage(withPlan({}, { coverageLean: 'ZONE' }), c, 1n).defense;
    assert.ok((man.MAN ?? 0) > (zone.MAN ?? 0));
    const blitz = schemeUsage(withPlan({}, { blitzRate: 0.45 }), c, 1n).defense;
    assert.ok((blitz.BLITZ ?? 0) > (man.BLITZ ?? 0));
  });
});

describe('scheme fit (docs/04 §6.2)', () => {
  const gunslinger = player('QB', {
    THP: 92,
    DAC: 92,
    PKT: 85,
    SPD: 60,
    ACC: 60,
    AGI: 60,
    TOR: 60,
  });
  const scrambler = player('QB', { SPD: 95, ACC: 92, AGI: 92, TOR: 90, CAR: 85, THP: 66, DAC: 62 });
  const fit = (p: PlayerSnapshot, t: TeamSnapshot) => schemeFit(p, t, c, 1n)!;

  it('an all-70 player fits every scheme at 50; the fit is 0–100', () => {
    assert.equal(fit(player('QB', {}), airRaid).fit, 50);
    for (const p of [gunslinger, scrambler])
      for (const t of [airRaid, ground]) {
        const f = fit(p, t).fit;
        assert.ok(f >= 0 && f <= 100 && Number.isInteger(f));
      }
  });

  it('the arm fits the air raid better than the legs do, whatever the OVR', () => {
    assert.ok(fit(gunslinger, airRaid).fit > fit(scrambler, airRaid).fit);
    assert.ok(fit(gunslinger, airRaid).fit > fit(gunslinger, ground).fit);
    assert.ok(fit(gunslinger, airRaid).fit > 50);
    // A stronger all-round QB does not fit better just for being stronger.
    const star = player('QB', Object.fromEntries(Object.keys(flatAttrs(70)).map((k) => [k, 88])));
    assert.ok(ovr(star, c.ratings) > ovr(gunslinger, c.ratings));
    assert.equal(fit(star, airRaid).fit, 50);
  });

  it('says which families make the difference; kickers have no fit', () => {
    const f = fit(gunslinger, airRaid);
    assert.ok(f.families.length > 0);
    const sum = f.families.reduce((a, x) => a + x.contribution, 0);
    assert.ok(Math.abs(sum - (f.value - f.neutralValue)) < 1e-9, 'contributions add up');
    assert.equal(f.families[0]!.family, 'DEEP_SHOT');
    assert.equal(
      f.families[0]!.family,
      [...f.families].sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))[0]!
        .family,
    );
    assert.equal(schemeFit(player('K', {}), airRaid, c, 1n), null);
  });

  it('defenders use the defensive families', () => {
    const manCorner = player('CB', { MCV: 95, PRS: 92, ZCV: 55, BSK: 60 });
    const man = withPlan({}, { coverageLean: 'MAN', blitzRate: 0.35 });
    const zone = withPlan({}, { coverageLean: 'ZONE', blitzRate: 0.1 });
    assert.ok(fit(manCorner, man).fit > fit(manCorner, zone).fit);
  });
});
