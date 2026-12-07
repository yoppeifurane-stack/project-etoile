/** Scene photos (ADR-018, docs/11 §12): file names, and the photo a visit shows. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseSceneFilename, pickScenePhoto, sceneDraw, sceneFilename, sceneGestures, scenePrompt } from '../../src/art/scenePhoto.ts';

const chars = [
  { key: 'eva', firstName: 'Eva', lastName: 'Carlisle' },
  { key: 'mio', firstName: 'Mio', lastName: 'Tachibana' },
  { key: 'seraphina', firstName: 'Séraphina', lastName: 'Dubois' },
];

describe('scene photo names', () => {
  it('reads name, place and number in any case', () => {
    assert.deepEqual(parseSceneFilename('eva_carlisle_sauna_01.png', chars), { key: 'eva', venue: 'sauna', number: 1 });
    assert.deepEqual(parseSceneFilename('Mio_Tachibana_NightPool_12.JPG', chars), { key: 'mio', venue: 'nightpool', number: 12 });
    assert.deepEqual(parseSceneFilename('seraphina_dubois_spa.webp', chars), { key: 'seraphina', venue: 'spa' });
    assert.deepEqual(parseSceneFilename('eva_pool_3.png', chars), { key: 'eva', venue: 'pool', number: 3 });
  });
  it('leaves other names alone', () => {
    assert.equal(parseSceneFilename('eva_carlisle_main.png', chars), undefined);
    assert.equal(parseSceneFilename('nobody_here_sauna_01.png', chars), undefined);
    assert.equal(parseSceneFilename('eva_carlisle_sauna_smile.png', chars), undefined);
    assert.equal(parseSceneFilename('sauna_01.png', chars), undefined);
    assert.equal(parseSceneFilename('eva_carlisle_sauna_01.gif', chars), undefined);
  });
  it('writes the name it reads', () => {
    const name = sceneFilename(chars[2]!, 'massage', 4);
    assert.equal(name, 'seraphina_dubois_massage_04.png');
    assert.deepEqual(parseSceneFilename(name, chars), { key: 'seraphina', venue: 'massage', number: 4 });
  });
});

describe('the photo a visit shows', () => {
  const photos = (seen: boolean[]) => seen.map((s, i) => ({ hash: `h${i + 1}`, number: i + 1, seen: s }));
  it('none without photos', () => {
    assert.equal(pickScenePhoto([], 'v'), undefined);
  });
  it('an unseen one, the same for the same visit', () => {
    const p = photos([true, false, true, false]);
    for (let v = 0; v < 30; v++) {
      const pick = pickScenePhoto(p, `2027-05-0${v % 9}|${v}`)!;
      assert.ok(['h2', 'h4'].includes(pick.hash));
      assert.equal(pick.reset, false);
      assert.deepEqual(pickScenePhoto(p, `2027-05-0${v % 9}|${v}`), pick);
    }
  });
  it('every photo seen once before any comes back, and not the last one twice in a row', () => {
    let p = photos([false, false, false, false, false]);
    let last: string | undefined;
    const order: string[] = [];
    for (let v = 0; v < 15; v++) {
      const pick = pickScenePhoto(p, `visit-${v}`, last)!;
      assert.notEqual(pick.hash, last);
      if (pick.reset) p = p.map((x) => ({ ...x, seen: false }));
      p = p.map((x) => (x.hash === pick.hash ? { ...x, seen: true } : x));
      order.push(pick.hash);
      last = pick.hash;
    }
    assert.equal(new Set(order.slice(0, 5)).size, 5);
    assert.equal(new Set(order.slice(5, 10)).size, 5);
  });
  it('one photo comes back every time', () => {
    assert.deepEqual(pickScenePhoto(photos([true]), 'x', 'h1'), { hash: 'h1', reset: true });
  });
});

describe('the scene photo prompt (docs/11 §12)', () => {
  const place = {
    setting: 'A modern Finnish-style sauna with pale aspen benches and a black stone heater.',
    gestures: ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9', 'g10'],
    outfit: 'a sporty two-piece swimsuit',
    cover: 'swimwear that covers at least as much as a sporty bikini',
    tier: 2,
  };
  const expressions = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8'];
  const heads = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
  const shared = { attach: 'ATTACHED REFERENCE: attach her picture.', style: 'PHOTO STYLE: realistic, 3:4, 85 mm.', expressions, heads, rules: 'RULES: 20. Coverage: {cover} (level {tier} of 3). No nudity.', softer: 'make it more modest.' };
  const input = { name: 'Eva Carlisle', position: 'WR', looks: 'long auburn hair', seed: 's1', place, shared };
  it('puts the attachment first, the place sheet, three gestures, the rules and the softer line', () => {
    const p = scenePrompt(input);
    assert.ok(p.startsWith('ATTACHED REFERENCE'));
    assert.ok(p.includes('CHARACTER — Eva Carlisle: adult woman, 20 years old'));
    assert.ok(p.includes(`PLACE: ${place.setting}`));
    assert.match(p, /POSE \(choose one\): 1\) g\d+; 2\) g\d+; 3\) g\d+\./);
    assert.ok(p.includes('Coverage: swimwear that covers at least as much as a sporty bikini (level 2 of 3)'));
    assert.ok(p.trimEnd().endsWith('IF REFUSED: make it more modest.'));
    assert.ok(!p.includes('FACE SHEET'));
    assert.ok(scenePrompt({ ...input, faceSheet: 'oval face' }).includes('FACE SHEET (keep this exact face): oval face'));
  });
  it('three different gestures, the same for the same seed, others for another', () => {
    const a = sceneGestures(place.gestures, 's1');
    assert.equal(new Set(a).size, 3);
    assert.deepEqual(sceneGestures(place.gestures, 's1'), a);
    const seen = new Set<string>();
    for (let k = 0; k < 20; k++) seen.add(sceneGestures(place.gestures, `s${k}`).join());
    assert.ok(seen.size > 10);
  });
  it('an expression and a head angle after the pose, the same for a seed, drawn apart from the gestures (T13-06)', () => {
    const p = scenePrompt(input);
    const lines = p.split('\n\n');
    const at = (head: string) => lines.findIndex((l) => l.startsWith(head));
    assert.deepEqual([at('POSE'), at('EXPRESSION'), at('HEAD'), at('OUTFIT')].map((x, k, a) => x - a[0]!), [0, 1, 2, 3]);
    assert.match(lines[at('EXPRESSION')]!, /^EXPRESSION: e\d, clear and strong\.$/);
    assert.match(lines[at('HEAD')]!, /^HEAD: h\d; her eyes meet the camera\.$/);
    assert.equal(scenePrompt(input), p);
    const faces = new Set<string>();
    const angles = new Set<string>();
    for (let k = 0; k < 40; k++) {
      faces.add(sceneDraw(expressions, 'scene-expression', `s${k}`));
      angles.add(sceneDraw(heads, 'scene-head', `s${k}`));
    }
    assert.ok(faces.size >= 5 && angles.size >= 4);
    // Its own stream: the expression does not follow the head angle's draw.
    const pairs = new Set<string>();
    for (let k = 0; k < 40; k++) pairs.add(`${sceneDraw(expressions, 'scene-expression', `s${k}`)}|${sceneDraw(heads, 'scene-head', `s${k}`)}`);
    assert.ok(pairs.size > Math.max(faces.size, angles.size));
  });
  it('the content: the attachment says not to copy her expression, the style no longer sets one', async () => {
    const { readFileSync } = await import('node:fs');
    const v = JSON.parse(readFileSync(new URL('../../../../content/scenes/venues.json', import.meta.url), 'utf8')) as { photo: { attach: string; style: string; expressions: string[]; heads: string[] } };
    assert.ok(v.photo.attach.includes('Keep her face, hair and build exactly as in it. Show her figure as healthy and softly curvy, true to her own build. Do NOT copy her expression, head angle, gaze or pose from the attached picture.'));
    assert.ok(!v.photo.style.includes('looking natural and relaxed'));
    // T13-07: the candid phone-photo style, nine expressions.
    assert.ok(v.photo.style.startsWith('PHOTO STYLE: a realistic, candid photo that looks like a real private picture from the camera roll of someone she trusts'));
    assert.ok(!/85 mm|opaque/i.test(JSON.stringify(v.photo)));
    assert.equal(v.photo.expressions.length, 9);
    assert.ok(v.photo.expressions.includes("a teasing look as if saying 'don't take that'"));
    assert.equal(v.photo.heads.length, 6);
  });
});
