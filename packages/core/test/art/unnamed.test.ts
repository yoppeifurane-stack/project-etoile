/** Adding pictures without file names (docs/11 §4.1.1; T3-14). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  artFamily,
  assignUnnamedArt,
  parseTargetKey,
  targetKey,
  unnamedChoices,
  variantAllowed,
  type UnnamedArtFile,
} from '../../src/index.ts';

const stand = (name: string, time: number): UnnamedArtFile => ({
  name,
  width: 1200,
  height: 2400,
  hasAlpha: true,
  time,
});
const card = (name: string, time: number): UnnamedArtFile => ({
  name,
  width: 1200,
  height: 1600,
  hasAlpha: false,
  time,
});

describe('artFamily', () => {
  it('puts 1:2 see-through pictures with the standing ones and 3:4 with the cards', () => {
    assert.equal(artFamily(1200, 2400, true), 'STAND');
    assert.equal(artFamily(1000, 2100, true), 'STAND');
    assert.equal(artFamily(1200, 1600, false), 'CARD');
    assert.equal(artFamily(1200, 1600, true), 'CARD');
  });
  it('leaves other shapes and opaque 1:2 pictures to the player', () => {
    assert.equal(artFamily(1200, 2400, false), null);
    assert.equal(artFamily(1600, 1600, false), null);
    assert.equal(artFamily(1920, 1080, true), null);
    assert.equal(artFamily(0, 100, true), null);
  });
});

describe('assignUnnamedArt', () => {
  it('gives the standing family its expressions in time order', () => {
    const files = [stand('c', 3), stand('a', 1), stand('b', 2)];
    const got = assignUnnamedArt(files).map((x) => x.target && targetKey(x.target));
    assert.deepEqual(got, ['STAND:SERIOUS', 'STAND', 'STAND:SMILE']);
  });
  it('gives the card family main, away, practice, casual, then event outfits', () => {
    const files = [1, 2, 3, 4, 5, 6].map((n) => card(`f${n}`, n));
    const got = assignUnnamedArt(files).map((x) => x.target && targetKey(x.target));
    assert.deepEqual(got, [
      'MAIN',
      'CARD:UNIFORM_AWAY',
      'CARD:PRACTICE',
      'CARD:CASUAL',
      'CARD:EVENT_1',
      'CARD:EVENT_2',
    ]);
  });
  it('counts each family on its own and leaves the rest unassigned', () => {
    const files = [card('x', 5), stand('y', 1), { ...card('sq', 0), width: 1600 }, card('w', 2)];
    const got = assignUnnamedArt(files);
    assert.deepEqual(
      got.map((x) => [x.family, x.target && targetKey(x.target)]),
      [
        ['CARD', 'CARD:UNIFORM_AWAY'],
        ['STAND', 'STAND'],
        [null, null],
        ['CARD', 'MAIN'],
      ],
    );
  });
  it('leaves standing pictures beyond the six expressions unassigned', () => {
    const files = [0, 1, 2, 3, 4, 5, 6].map((n) => stand(`s${n}`, n));
    const got = assignUnnamedArt(files);
    assert.equal(got[5]!.target && targetKey(got[5]!.target), 'STAND:SURPRISED');
    assert.equal(got[6]!.target, null);
    assert.equal(got[6]!.family, 'STAND');
  });
  it('breaks equal times by name, whatever order the files were picked in', () => {
    const a = assignUnnamedArt([card('b', 1), card('a', 1)]);
    const b = assignUnnamedArt([card('a', 1), card('b', 1)]);
    assert.equal(targetKey(a[1]!.target!), 'MAIN');
    assert.equal(targetKey(b[0]!.target!), 'MAIN');
  });
});

describe('choices and keys', () => {
  it('lists the card targets, event outfits and the standing order', () => {
    const keys = unnamedChoices(2).map(targetKey);
    assert.deepEqual(keys.slice(0, 6), [
      'MAIN',
      'CARD:UNIFORM_AWAY',
      'CARD:PRACTICE',
      'CARD:CASUAL',
      'CARD:EVENT_1',
      'CARD:EVENT_2',
    ]);
    assert.equal(keys.at(-1), 'STAND:SURPRISED');
    for (const k of keys) {
      const t = parseTargetKey(k)!;
      assert.equal(variantAllowed(t.slot, t.variant), true, k);
    }
  });
  it('round-trips keys and refuses unknown slots', () => {
    assert.deepEqual(parseTargetKey('CARD:EVENT_3'), { slot: 'CARD', variant: 'EVENT_3' });
    assert.deepEqual(parseTargetKey('MAIN'), { slot: 'MAIN', variant: '' });
    assert.equal(parseTargetKey(''), undefined);
    assert.equal(parseTargetKey('FACE'), undefined);
    assert.equal(variantAllowed('MAIN', 'EVENT_1'), true);
    assert.equal(variantAllowed('MAIN', 'NORMAL'), false);
    assert.equal(variantAllowed('CARD', 'EVENT_0'), false);
  });
});
