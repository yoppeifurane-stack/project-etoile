/**
 * The main characters' own faces (T7-11, docs/11 §6): every `appearance` in the content is one the
 * portrait generator draws, and the title screen's lead has one.
 * @see docs/11_art_pipeline.md §6
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { EYE_COLORS, FEATURES, HAIR_COLORS, HAIR_STYLES, LENGTH_OF, portraitSvg, type Appearance } from '../../src/index.ts';

const dir = new URL('../../../../content/characters/', import.meta.url);
const chars = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as { id: string; role: string; appearance?: Appearance });

const RANK = { SHORT: 0, MEDIUM: 1, LONG: 2 } as const;

describe("the main characters' faces", () => {
  it('values of the generator, the length of the style; a portrait draws', () => {
    const withFace = chars.filter((c) => c.appearance);
    assert.ok(withFace.length >= 8);
    for (const { id, appearance: a } of withFace) {
      assert.ok(HAIR_COLORS.includes(a!.hairColor), `${id} hair color`);
      assert.ok(HAIR_STYLES.includes(a!.hairStyle), `${id} hair style`);
      // The style's length, or longer (T7-28: naomi's long curls; docs/11 §5.1 keeps the length as its own item).
      assert.ok(RANK[a!.hairLength] >= RANK[LENGTH_OF[a!.hairStyle]], `${id} hair length`);
      assert.ok(EYE_COLORS.includes(a!.eyeColor), `${id} eyes`);
      for (const f of a!.features) assert.ok(FEATURES.includes(f), `${id} ${f}`);
      assert.match(portraitSvg({ seed: 1, appearance: a!, colors: { primary: '#123456', secondary: '#ffffff' } }), /^<svg/);
    }
  });
});
