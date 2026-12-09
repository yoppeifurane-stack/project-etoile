/** Scene photos (ADR-018, docs/11 §12): file names, and the photo a visit shows. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseSceneFilename, pickScenePhoto, sceneFilename } from '../../src/art/scenePhoto.ts';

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
