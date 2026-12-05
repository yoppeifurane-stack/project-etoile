/** The memorial prompt (docs/11 §5.3, T6-13). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { memorialPrompt, type Appearance, type MemorialTemplate } from '../../src/index.ts';

const template = JSON.parse(readFileSync(new URL('../../../../content/memorial_prompts.json', import.meta.url), 'utf8')) as MemorialTemplate;
const appearance: Appearance = { hairColor: 'BLACK', hairStyle: 'PONYTAIL', hairLength: 'LONG', eyeColor: 'BROWN', skinTone: 3, build: 'ATHLETIC', features: [] };
const colors = { primary: '#5B2D8E', secondary: '#C9A227' };
const person = { teamStyle: '', uniformNote: '', teamName: 'Las Vegas', colors, age: 19, position: 'QB', appearance };

describe('memorial prompt (T6-13)', () => {
  it('has the style, the scene, each look, the colours, the adult statement and the freedom', () => {
    const p = memorialPrompt(template, { kind: 'BOND5', colors, weather: 'rain', cast: [person] });
    // The style block may have several lines (the default has three paragraphs).
    assert.ok(p.startsWith(`${template.style}\n`));
    const lines = p.slice(template.style.length + 1).split('\n');
    assert.match(lines[0]!, /general manager/);
    assert.match(lines[0]!, /light rain/);
    // The age is never under the prompt's minimum (docs/11 §8).
    assert.match(p, /adult woman, 20 years old/);
    assert.match(p, /#5B2D8E/);
    assert.ok(lines.includes(template.adults));
    assert.equal(lines.at(-1), template.freedom);
  });
  it('the user style replaces the default; several characters are numbered; a team milestone with nobody', () => {
    const p = memorialPrompt(template, { kind: 'FIRST_WIN', style: 'watercolor', colors, cast: [person, { ...person, position: 'WR' }] });
    assert.equal(p.split('\n')[0], 'watercolor');
    assert.match(p, /character 1: .*quarterback/);
    assert.match(p, /character 2: /);
    assert.match(memorialPrompt(template, { kind: 'BOWL', colors, cast: [] }), new RegExp(template.team));
  });
  it('writes an award out in words', () => {
    assert.match(memorialPrompt(template, { kind: 'AWARD', detail: 'MVP', colors, cast: [person] }), /Most Valuable Player award/);
  });
  it("a unique character by her own looks, not the generator's appearance (T7-11)", () => {
    const p = memorialPrompt(template, { kind: 'FIRST_WIN', colors, cast: [{ ...person, look: 'honey-blonde hair, blue eyes' }, person] });
    assert.match(p, /character 1: adult woman, 20 years old, professional American football quarterback, honey-blonde hair, blue eyes/);
    assert.doesNotMatch(p.split('\n').find((l) => l.startsWith('character 1'))!, /ponytail/);
    assert.match(p, /character 2: .*ponytail/);
  });
});
