import { describe, expect, it } from 'vitest';
import { EMPTY_MANIFEST, type Manifest } from '@etoile/assets';
import { AssetProvider } from './provider.ts';
import { LAYER, SceneDirector, type AudioSink } from './director.ts';
import { memoryArtLibrary } from '../art/library.ts';
import { isLibraryUrl } from './userAssets.ts';

const manifest: Manifest = {
  ...EMPTY_MANIFEST,
  bg: { office_day: [{ file: 'bg/office_day.webp', bytes: 1, orientation: 'portrait' }] },
  bgm: { office_calm: [{ file: 'bgm/office_calm.mp3', bytes: 1 }] },
};
const url = (hash: string, variant: string) => `etoile-art://localhost/${hash}/${variant}`;

/** A made-up PNG header of a size (the preview library reads only the header). */
function png(w: number, h: number): Uint8Array {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer);
  v.setUint32(16, w);
  v.setUint32(20, h);
  b[24] = 8;
  b[25] = 6;
  return b;
}

describe('imported assets in the scenes (AS-13)', () => {
  it('an import is used before the app file of its key, and taking it off gives the app file back', () => {
    const d = new SceneDirector(new AssetProvider({ manifest, base: '/assets/' }));
    const music: (string | null)[] = [];
    d.audio = { music: (t) => music.push(t ? t.url : null), jingle: () => undefined } satisfies AudioSink;
    d.setScreen('portrait');
    d.push('office', { time: 'day' }, LAYER.base);
    expect(d.getSnapshot().background?.url).toBe('/assets/bg/office_day.webp');
    const row = { kind: 'bg' as const, key: 'office_day', number: 1, hash: 'aa', ext: 'webp', width: 1707, height: 2560, orientation: 'portrait' as const, bytes: 9, poster: false, addedAt: 'x' };
    const tune = { kind: 'bgm' as const, key: 'office_calm', number: 1, hash: 'mm', ext: 'mp3', bytes: 9, poster: false, addedAt: 'x' };
    d.setUserAssets([row, tune], url);
    expect(d.getSnapshot().background).toMatchObject({ url: 'etoile-art://localhost/aa/asset', fit: 'cover' });
    // The music of the playing key changed: the imported track starts.
    expect(music.at(-1)).toBe('etoile-art://localhost/mm/asset');
    d.setUserAssets([], url);
    expect(d.getSnapshot().background?.url).toBe('/assets/bg/office_day.webp');
    expect(music.at(-1)).toBe('/assets/bgm/office_calm.mp3');
  });

  it('the provider passes an imported URL through and tells library URLs', () => {
    const p = new AssetProvider({ manifest, base: '/assets/' });
    expect(p.url('etoile-art://localhost/aa/asset')).toBe('etoile-art://localhost/aa/asset');
    expect(p.url('bg/x.webp')).toBe('/assets/bg/x.webp');
    expect(isLibraryUrl('etoile-art://localhost/aa/asset')).toBe(true);
    expect(isLibraryUrl('http://etoile-art.localhost/aa/asset')).toBe(true);
    expect(isLibraryUrl('/assets/fx/win.mp4')).toBe(false);
  });

  it('the preview library numbers imports per key, tells the shape, and takes them off', async () => {
    const lib = memoryArtLibrary();
    const a = await lib.assetImport('bg', 'cafe_day', png(1024, 1536), { now: 'n' });
    expect([a.number, a.orientation]).toEqual([1, 'portrait']);
    const b = await lib.assetImport('bg', 'cafe_day', png(1536, 1024), { now: 'n' });
    expect([b.number, b.orientation]).toEqual([2, 'landscape']);
    expect(await lib.assetImport('bg', 'cafe_day', png(1024, 1536), { now: 'n' })).toEqual(a);
    const id3 = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3]);
    await expect(lib.assetImport('fx', 'win', id3, { now: 'n' })).rejects.toThrow();
    expect((await lib.assetImport('jingle', 'win', id3, { now: 'n', seconds: 3 })).ext).toBe('mp3');
    await lib.assetRemove('bg', 'cafe_day', 1);
    expect((await lib.assets()).map((x) => `${x.kind}:${x.key}:${x.number}`)).toEqual(['bg:cafe_day:2', 'jingle:win:1']);
    await lib.assetClear('bg', 'cafe_day');
    expect((await lib.assets()).length).toBe(1);
  });
});
