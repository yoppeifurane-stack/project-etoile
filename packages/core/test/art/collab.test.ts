/** T12-09: the collab request's prompt (docs/11 §11). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { collabPrompt, COLLAB_FINISH } from '../../src/index.ts';

const base = {
  style: 'ART STYLE — HYBRID REALISM',
  a: { name: 'Sophie Martin', position: 'WR', looks: 'light chestnut wavy hair', faceSheet: 'oval face, amber eyes' },
  b: { name: 'Eva Carlyle', position: 'QB', looks: 'long blonde hair' },
  scene: 'studying French flash cards together',
  place: 'a cozy corner café',
  season: '',
  outfit: 'everyday casual clothes',
  cover: 'tops and trousers',
  pose: 'taking a selfie together',
  framing: 'medium shot',
  rarity: 'SR' as const,
  fanService: 1,
  colors: { primary: '#23407a', secondary: '#c99a2e' },
};

describe('collab prompt (T12-09)', () => {
  it('the style, the SSR finish, image 1 is A and image 2 is B, looks and FACE SHEET, scene, outfit, pose, the rules', () => {
    const p = collabPrompt(base);
    assert.ok(p.startsWith('ART STYLE — HYBRID REALISM'));
    assert.ok(p.includes(COLLAB_FINISH));
    assert.match(p, /Image 1 is character A \(Sophie Martin\); image 2 is character B \(Eva Carlyle\)/);
    assert.match(p, /CHARACTER A — Sophie Martin: adult woman, 20 years old, professional American football wide receiver; light chestnut wavy hair; FACE SHEET \(keep this exact face\): oval face, amber eyes/);
    assert.match(p, /CHARACTER B — Eva Carlyle: .*quarterback; long blonde hair\n/);
    assert.ok(!/CHARACTER B.*FACE SHEET/.test(p));
    assert.match(p, /SCENE: studying French flash cards together, a cozy corner café\./);
    assert.match(p, /OUTFIT: everyday casual clothes\. Coverage: tops and trousers\./);
    assert.match(p, /fictional adults, 20 years old, and must not resemble any real person/);
    assert.ok(!/opaque/i.test(p), "no opaque-fabric rule (T13-07: the user adds it if wanted)");
    assert.match(p, /fan-service level 1 of 3/);
    assert.match(p, /No nudity, no sexual acts and no sexual touching/);
    assert.ok(!/\b(teen|girl|child|minor)\b/i.test(p));
  });
});
