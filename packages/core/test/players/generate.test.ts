/**
 * Player generation (T2-11): template → attributes → OVR fit → abilities → profile.
 * @see docs/04 §12.1, docs/05 §7
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ATTR_CODES, createRng, type Position } from '@etoile/engine';
import { generatePlayer, ovr } from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const byId = new Map(c.abilities.map((a) => [a.id, a]));
const POSITIONS: readonly Position[] = [
  'QB', 'RB', 'FB', 'WR', 'TE', 'OT', 'OG', 'C', 'DE', 'DT', 'OLB', 'ILB', 'CB', 'S', 'K', 'P',
]; // prettier-ignore

const gen = (position: Position, target: number, seed = 1n, i = 0) =>
  generatePlayer({ id: `G-${i}`, position, ovr: target }, c, createRng(seed, `gen-${i}`));

describe('generatePlayer: attributes', () => {
  it('lands on the target OVR within a point (inside the attribute range)', () => {
    for (const pos of POSITIONS)
      for (const target of [50, 62, 70, 80, 88]) {
        const g = gen(pos, target, 3n, target);
        assert.ok(Math.abs(ovr(g.player, c.ratings) - target) <= 1, `${pos} ${target}`);
        for (const code of ATTR_CODES) {
          const v = g.player.attrs[code];
          assert.ok(Number.isInteger(v) && v >= 40 && v <= 99, `${pos} ${code} ${v}`);
        }
      }
  });

  it('is deterministic for a seed and differs between seeds', () => {
    assert.deepEqual(gen('WR', 72, 5n), gen('WR', 72, 5n));
    assert.notDeepEqual(gen('WR', 72, 5n).player.attrs, gen('WR', 72, 6n).player.attrs);
  });

  it('play styles vary: many WRs get more than one style label', () => {
    const styles = new Set(
      Array.from({ length: 40 }, (_, i) => gen('WR', 70, 7n, i).profile.archetype),
    );
    assert.ok(styles.size >= 3, [...styles].join(','));
  });
});

describe('generatePlayer: abilities (docs/04 §12.1)', () => {
  const N = 3000;
  const sample = (target: number) => {
    const ps = Array.from({ length: N }, (_, i) =>
      gen(POSITIONS[i % POSITIONS.length]!, target, 11n, i),
    );
    const positive = ps.flatMap((p) =>
      p.player.abilities.filter((a) => byId.get(a)!.category === 'POSITIVE'),
    );
    const reds = ps.filter((p) =>
      p.player.abilities.some((a) => byId.get(a)!.category === 'NEGATIVE'),
    );
    return { ps, positive, reds };
  };

  it('the mean count follows the band (0.5 / 1.0 / 1.5 / 2.2)', () => {
    for (const [target, mean] of [
      [50, 0.5],
      [60, 1.0],
      [70, 1.5],
      [80, 2.2],
    ] as const) {
      const { positive } = sample(target);
      assert.ok(Math.abs(positive.length / N - mean) < 0.08, `${target}: ${positive.length / N}`);
    }
  });

  it('red abilities: 25%, 15% from OVR 75; at most one', () => {
    assert.ok(Math.abs(sample(68).reds.length / N - 0.25) < 0.03);
    assert.ok(Math.abs(sample(80).reds.length / N - 0.15) < 0.03);
    for (const p of sample(68).ps)
      assert.ok(p.player.abilities.filter((a) => byId.get(a)!.category === 'NEGATIVE').length <= 1);
  });

  it('rarity by band; Legendary only from 65, never two; no combos; only own position', () => {
    const low = sample(50).positive.map((a) => byId.get(a)!.rarity);
    assert.ok(!low.includes('ELITE') && !low.includes('LEGENDARY'));
    const high = sample(82);
    const rar = high.positive.map((a) => byId.get(a)!.rarity);
    // Positions without a Legendary/Elite take the next rarity down, so the shares are lower bounds.
    assert.ok(rar.filter((r) => r === 'UNCOMMON').length / rar.length > 0.4);
    assert.ok(rar.includes('LEGENDARY') && rar.includes('ELITE'));
    for (const p of high.ps) {
      const ids = p.player.abilities;
      assert.equal(new Set(ids).size, ids.length);
      assert.ok(ids.filter((a) => byId.get(a)!.rarity === 'LEGENDARY').length <= 1);
      assert.ok(ids.filter((a) => byId.get(a)!.category === 'POSITIVE').length <= 5);
      for (const a of ids) {
        assert.notEqual(byId.get(a)!.category, 'COMBO');
        assert.ok(
          byId.get(a)!.positions.includes(p.player.position),
          `${a} at ${p.player.position}`,
        );
      }
    }
  });

  it('abilities lean toward the player’s strong attributes', () => {
    // Fast WRs get Burner (SPD) more often than slow ones (by rate).
    const n = { fast: 0, fastHas: 0, slow: 0, slowHas: 0 };
    for (let i = 0; i < 3000; i++) {
      const g = gen('WR', 75, 13n, i);
      const has = g.player.abilities.includes('WR_BURNER') ? 1 : 0;
      if (g.player.attrs.SPD >= 80) (n.fast++, (n.fastHas += has));
      if (g.player.attrs.SPD <= 72) (n.slow++, (n.slowHas += has));
    }
    assert.ok(n.fastHas / n.fast > 1.3 * (n.slowHas / n.slow), JSON.stringify(n));
  });

  it('abilities: false skips them', () => {
    const g = generatePlayer(
      { id: 'X', position: 'QB', ovr: 85, abilities: false },
      c,
      createRng(1n, 'x'),
    );
    assert.deepEqual(g.player.abilities, []);
  });
});

describe('generatePlayer: profile', () => {
  const ps = Array.from({ length: 2000 }, (_, i) =>
    gen(POSITIONS[i % POSITIONS.length]!, 65, 17n, i),
  );

  it('has a name from the region pool, a rookie age, a body and hidden traits', () => {
    for (const { profile: p } of ps.slice(0, 200)) {
      const region = c.generation.profile.regions.find((r) => r.id === p.region)!;
      assert.ok(region.first.includes(p.firstName) && region.last.includes(p.lastName));
      assert.equal(p.nativeLang, region.lang);
      assert.ok(p.age >= 21 && p.age <= 23);
      assert.ok(p.heightCm > 140 && p.heightCm < 210 && p.weightKg > 40 && p.weightKg < 140);
      assert.ok(['L', 'R'].includes(p.handedness));
      assert.ok(Number.isInteger(p.portraitSeed) && p.portraitSeed >= 0);
    }
  });

  it('shares: French speakers 15–20% (docs/05 §7.3), growth types (docs/02 §6.2)', () => {
    const fr = ps.filter((p) => p.profile.nativeLang === 'fr').length / ps.length;
    assert.ok(fr >= 0.15 && fr <= 0.21, `${fr}`);
    const early = ps.filter((p) => p.profile.growthType === 'EARLY').length / ps.length;
    assert.ok(Math.abs(early - 0.25) < 0.03, `${early}`);
  });

  it('an age can be given; OL are heavier than CBs', () => {
    const g = generatePlayer({ id: 'X', position: 'S', ovr: 70, age: 29 }, c, createRng(1n, 'x'));
    assert.equal(g.profile.age, 29);
    const w = (pos: Position) =>
      ps.filter((p) => p.player.position === pos).reduce((t, p) => t + p.profile.weightKg, 0);
    assert.ok(w('OT') > w('CB'));
  });
});

describe('generatePlayer: the thermostat on rarities (docs/05 §7.2)', () => {
  it('more Elite and Legendary abilities with a scale above 1, none with 0', () => {
    const count = (scale?: { ELITE: number; LEGENDARY: number }) => {
      let n = 0;
      for (let i = 0; i < 400; i++) {
        const g = generatePlayer(
          { id: `T-${i}`, position: 'WR', ovr: 82, ...(scale ? { rarityScale: scale } : {}) },
          c,
          createRng(5n, `therm-${i}`),
        );
        n += g.player.abilities.filter((id) => {
          const r = c.abilities.find((a) => a.id === id)?.rarity;
          return r === 'ELITE' || r === 'LEGENDARY';
        }).length;
      }
      return n;
    };
    const base = count();
    assert.ok(count({ ELITE: 2, LEGENDARY: 2 }) > base * 1.3, `${base}`);
    assert.equal(count({ ELITE: 0, LEGENDARY: 0 }), 0);
  });
});
