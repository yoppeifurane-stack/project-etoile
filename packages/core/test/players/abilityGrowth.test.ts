import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ATTR_CODES, createRng, type Attrs } from '@etoile/engine';
import {
  abilityLevel,
  abilityThermostat,
  epiphanyCandidates,
  promotionLines,
  rollEpiphany,
  seasonEndChanges,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const g = c.abilityGrowth;
const attrs = (v: number, o: Partial<Record<string, number>> = {}): Attrs =>
  Object.fromEntries(ATTR_CODES.map((k) => [k, o[k] ?? v])) as Attrs;
const week = { snapShare: 1, practiced: new Set<string>() };

describe('ability growth (T4-12, docs/04 §12)', () => {
  it('epiphany: level and playing time gate the chance; practice and veterans raise it', () => {
    const low = epiphanyCandidates({ position: 'QB', age: 25, attrs: attrs(60), abilities: [] }, week, c.abilities, g);
    assert.ok(low.length > 0 && low.every((x) => x.chance === 0));
    const p = { position: 'QB' as const, age: 25, attrs: attrs(90), abilities: [] };
    const fg = epiphanyCandidates(p, week, c.abilities, g).find((x) => x.id === 'QB_FIELD_GENERAL')!;
    assert.equal(fg.chance, g.epiphany.rarities.UNCOMMON.chance);
    // No Legendary, red or other positions' abilities.
    assert.ok(!epiphanyCandidates(p, week, c.abilities, g).some((x) => x.id === 'QB_MAESTRO' || x.id === 'RED_CHOKER' || x.id === 'WR_BURNER'));
    const benched = epiphanyCandidates(p, { ...week, snapShare: 0.2 }, c.abilities, g);
    assert.ok(benched.every((x) => x.chance === 0));
    const drilled = epiphanyCandidates(p, { ...week, practiced: new Set(['AWR']) }, c.abilities, g).find((x) => x.id === 'QB_FIELD_GENERAL')!;
    assert.equal(drilled.chance, fg.chance * g.epiphany.practiceMatch);
    const vet = epiphanyCandidates({ ...p, age: 31 }, week, c.abilities, g);
    assert.equal(vet.find((x) => x.id === 'QB_FIELD_GENERAL')!.chance, fg.chance * g.epiphany.veteranSkill);
    // A physical ability gets no veteran bonus (QB_ESCAPE: AGI).
    assert.equal(vet.find((x) => x.id === 'QB_ESCAPE')!.chance, epiphanyCandidates(p, week, c.abilities, g).find((x) => x.id === 'QB_ESCAPE')!.chance);
  });

  it('epiphany: held abilities, steps of a held line and full slots are out', () => {
    const p = { position: 'QB' as const, age: 25, attrs: attrs(95), abilities: ['QB_PRECISION'] };
    const ids = epiphanyCandidates(p, week, c.abilities, g).map((x) => x.id);
    assert.ok(!ids.includes('QB_PRECISION') && !ids.includes('QB_SURGEON'));
    const full = { ...p, abilities: ['QB_PRECISION', 'QB_CANNON', 'QB_ESCAPE', 'QB_QUICK_RELEASE', 'QB_PA_ARTIST', 'RED_CHOKER'] };
    assert.deepEqual(epiphanyCandidates(full, week, c.abilities, g), []);
  });

  it('rollEpiphany: at most one, deterministic', () => {
    const cand = [{ id: 'A', chance: 1, level: 90, minLevel: 80 }, { id: 'B', chance: 1, level: 90, minLevel: 80 }];
    assert.equal(rollEpiphany(cand, createRng(1n, 'e')), 'A');
    assert.equal(rollEpiphany([{ id: 'A', chance: 0, level: 0, minLevel: 80 }], createRng(1n, 'e')), undefined);
  });

  it('promotion: level of the next step and games; awakening needs a historic season', () => {
    const p = { position: 'QB' as const, age: 27, attrs: attrs(70, { SAC: 92, MAC: 92, DAC: 92 }), abilities: ['QB_PRECISION'] };
    const [line] = promotionLines(p, { games: 17, awards: [] }, c.abilities, g);
    assert.equal(line!.to, 'QB_SURGEON');
    assert.equal(line!.chance, g.promotion.RARE.chance);
    assert.equal(promotionLines(p, { games: 5, awards: [] }, c.abilities, g)[0]!.chance, 0);
    assert.equal(promotionLines({ ...p, attrs: attrs(70) }, { games: 17, awards: [] }, c.abilities, g)[0]!.chance, 0);
    const e = { ...p, attrs: attrs(77), abilities: ['QB_SURGEON'] };
    const lines = promotionLines(e, { games: 17, awards: [] }, c.abilities, g);
    assert.deepEqual(lines.map((l) => [l.kind, l.to, l.chance]), [
      ['PROMOTION', 'QB_MAESTRO', 0],
      ['AWAKENING', 'QB_MAESTRO', 0],
    ]);
    const mvp = promotionLines(e, { games: 17, awards: ['MVP'] }, c.abilities, g);
    assert.equal(mvp[1]!.chance, g.awakening.chance);
    // A line to another position's step (WR_ROUTE_TECH → TE_MISMATCH) is not hers as a WR.
    assert.deepEqual(promotionLines({ ...p, position: 'WR', abilities: ['WR_ROUTE_TECH'] }, { games: 17, awards: [] }, c.abilities, g), []);
    // One Legendary a player.
    const two = promotionLines({ ...e, position: 'WR', abilities: ['WR_GLUE', 'WR_TAKEOVER'] }, { games: 17, awards: ['MVP'] }, c.abilities, g);
    assert.deepEqual(two, []);
  });

  it('season end: physical abilities go in decline under the requirement; promotions replace', () => {
    const slow = { position: 'WR' as const, age: 31, attrs: attrs(80, { SPD: 60 }), abilities: ['WR_BURNER', 'WR_SURE_HANDS'], inDecline: true };
    const out = seasonEndChanges(slow, { games: 3, awards: [] }, c.abilities, g, createRng(1n, 's'));
    assert.deepEqual(out, [{ kind: 'LOSS', from: 'WR_BURNER' }]);
    assert.deepEqual(seasonEndChanges({ ...slow, inDecline: false }, { games: 3, awards: [] }, c.abilities, g, createRng(1n, 's')), []);
    const star = { position: 'WR' as const, age: 26, attrs: attrs(95), abilities: ['WR_SURE_HANDS'], inDecline: false };
    let promoted = 0;
    for (let i = 0; i < 400; i++)
      if (seasonEndChanges(star, { games: 17, awards: [] }, c.abilities, g, createRng(BigInt(i), 's')).some((x) => x.kind === 'PROMOTION' && x.to === 'WR_GLUE')) promoted++;
    assert.ok(Math.abs(promoted / 400 - g.promotion.RARE.chance) < 0.08, `${promoted}`);
    // The thermostat's factor by the rarity the line goes to (T7-01): Elite halved, Legendary none.
    let halved = 0;
    for (let i = 0; i < 400; i++)
      if (seasonEndChanges(star, { games: 17, awards: [] }, c.abilities, g, createRng(BigInt(i), 's'), { ELITE: 0.5 }).some((x) => x.kind === 'PROMOTION')) halved++;
    assert.ok(Math.abs(halved / 400 - g.promotion.RARE.chance / 2) < 0.08, `${halved}`);
    const elite = { ...star, abilities: ['WR_GLUE'] };
    for (let i = 0; i < 50; i++)
      assert.deepEqual(seasonEndChanges(elite, { games: 17, awards: ['MVP'] }, c.abilities, g, createRng(BigInt(i), 's'), { LEGENDARY: 0 }), []);
    let up = 0;
    for (let i = 0; i < 50; i++) if (seasonEndChanges(elite, { games: 17, awards: ['MVP'] }, c.abilities, g, createRng(BigInt(i), 's')).length) up++;
    assert.ok(up > 0);
    assert.equal(abilityLevel({ relatedAttrs: ['SPD', 'ACC'] }, attrs(50, { SPD: 70 })), 60);
  });
});

describe('the ability thermostat (docs/05 §7.2)', () => {
  it('Legendary by the number of holders (D-20), Elite, Rare and red (T4-18), halved or ×1.5 epiphanies out of the band', () => {
    const g = c.abilityGrowth;
    const sh = { legendaryPct: 0.8, legendaryCount: 12, elitePct: 12, rarePct: 40, redPct: 30, positivePerStarter: 2 };
    assert.deepEqual(abilityThermostat(sh, g), {
      rarityScale: { RARE: 1, ELITE: 1, LEGENDARY: 1, NEGATIVE: 1 },
      epiphanyScale: 1,
    });
    assert.deepEqual(abilityThermostat({ ...sh, legendaryCount: 5, elitePct: 8, rarePct: 30, redPct: 22, positivePerStarter: 2.5 }, g), {
      rarityScale: { RARE: 1.2, ELITE: 1.6, LEGENDARY: 2, NEGATIVE: 1.25 },
      epiphanyScale: 0.5,
    });
    assert.deepEqual(abilityThermostat({ ...sh, legendaryCount: 20, elitePct: 16, rarePct: 50, redPct: 40, positivePerStarter: 1.2 }, g), {
      rarityScale: { RARE: 0.85, ELITE: 0.7, LEGENDARY: 0.25, NEGATIVE: 0.8 },
      epiphanyScale: 1.5,
    });
  });
});
