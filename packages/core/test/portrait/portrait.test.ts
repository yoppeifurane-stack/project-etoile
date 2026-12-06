/** Appearance profile and generated portraits (docs/11 §5.1, §6; T3-11). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  HAIR_STYLES,
  appearanceOf,
  buildOf,
  portraitParts,
  portraitSvg,
  type Appearance,
} from '../../src/index.ts';

const player = (seed: number, region = 'US') => ({
  portraitSeed: seed,
  region,
  position: 'WR',
  heightCm: 170,
  weightKg: 64,
});
const colors = { primary: '#5b2a86', secondary: '#f2c94c' };

describe('appearance and portraits (T3-11)', () => {
  it('the same seed gives the same appearance and picture', () => {
    const a = appearanceOf(player(123));
    assert.deepEqual(appearanceOf(player(123)), a);
    const svg = portraitSvg({ seed: 123, appearance: a, colors, jersey: 7 });
    assert.equal(portraitSvg({ seed: 123, appearance: a, colors, jersey: 7 }), svg);
    assert.match(svg, /^<svg[^>]*viewBox="0 0 120 140"/);
    assert.ok(svg.endsWith('</svg>'));
    assert.doesNotMatch(svg, /NaN|undefined/);
    assert.ok(svg.includes('>7</text>'));
    assert.ok(svg.includes(colors.primary));
  });

  it('without the backdrop she stands on nothing; the rest of her is the same (T11-03)', () => {
    const a = appearanceOf(player(123));
    const full = portraitSvg({ seed: 123, appearance: a, colors, jersey: 7 });
    const bare = portraitSvg({ seed: 123, appearance: a, colors, jersey: 7, backdrop: false });
    assert.ok(full.includes('fill="url(#bg)"'));
    assert.ok(!bare.includes('fill="url(#bg)"'));
    assert.equal(bare, full.replace('<rect width="120" height="140" fill="url(#bg)"/><circle cx="60" cy="58" r="46" fill="#ffffff" opacity="0.08"/>', ''));
  });

  it('every region keeps every skin tone and every hair style (no caricature)', () => {
    for (const region of ['US', 'FR', 'BE', 'QC']) {
      const tones = new Set<number>();
      const styles = new Set<string>();
      for (let s = 1; s <= 3000; s++) {
        const a = appearanceOf(player(s * 7919, region));
        tones.add(a.skinTone);
        styles.add(a.hairStyle);
      }
      assert.equal(tones.size, 10, region);
      // Every drawn style; TWIN_TAILS is a unique character's only (T7-24).
      assert.equal(styles.size, HAIR_STYLES.length - 1, region);
      assert.ok(!styles.has('TWIN_TAILS'), region);
    }
  });

  it('400 players are told apart', () => {
    const seen = new Set<string>();
    for (let s = 1; s <= 400; s++) {
      const seed = (s * 2654435761) >>> 1;
      seen.add(JSON.stringify([appearanceOf(player(seed)), portraitParts(seed)]));
    }
    assert.ok(seen.size >= 398, `${seen.size}`);
  });

  it('every style, feature, uniform and expression renders', () => {
    const base = appearanceOf(player(5));
    for (const hairStyle of HAIR_STYLES)
      for (const uniform of ['HOME', 'AWAY', 'PRACTICE'] as const) {
        const a: Appearance = {
          ...base,
          hairStyle,
          features: [
            'GLASSES',
            'EARRINGS',
            'HEADBAND',
            'EYE_BLACK',
            'NOSE_STRIP',
            'HAIR_CLIP',
            'EAR_CUFF',
            'FRECKLES',
            'BEAUTY_MARK',
          ],
        };
        for (const expression of ['NORMAL', 'SMILE'] as const) {
          const svg = portraitSvg({ seed: 9, appearance: a, colors, uniform, expression });
          assert.doesNotMatch(svg, /NaN|undefined/, `${hairStyle} ${uniform} ${expression}`);
        }
      }
  });

  it('build from position and size', () => {
    assert.equal(buildOf('OL', 185, 120), 'HEAVY');
    assert.equal(buildOf('DE', 183, 92), 'STRONG');
    assert.equal(buildOf('WR', 175, 62), 'SLIM');
    assert.equal(buildOf('CB', 170, 66), 'ATHLETIC');
  });
});
