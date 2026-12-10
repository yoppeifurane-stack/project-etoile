/** Study photos in the browser preview's library (ADR-023, docs/11 §13, T17-01): numbering, seen and reset, removal. */
import { describe, expect, it } from 'vitest';
import { memoryArtLibrary } from './library.ts';

/** A dummy PNG header of the size given (no user picture). */
function png(w: number, h: number): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => [...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]), ...chunk('IDAT', [0])]);
}

describe('memoryArtLibrary study photos', () => {
  it('numbers per character and tier, keeps one row per picture, and resets seen per tier', async () => {
    const lib = memoryArtLibrary();
    const a = await lib.studyImport(png(600, 800), 'eva', 3, 1, '2027-01-01');
    const b = await lib.studyImport(png(601, 800), 'eva', 3, 1, '2027-01-01');
    expect([a.number, b.number]).toEqual([1, 2]);
    expect(await lib.studyImport(png(600, 800), 'eva', 3, undefined, '2027-01-01')).toEqual(a);
    expect((await lib.studyImport(png(600, 800), 'eva', 1, undefined, '2027-01-01')).number).toBe(1);
    await expect(lib.studyImport(png(600, 800), 'eva', 7, undefined, '2027-01-01')).rejects.toThrow();
    expect(lib.studyUrl(a.hash)).toMatch(/^data:image\/png/);
    await lib.studySeen('eva', 3, a.hash, false);
    await lib.studySeen('eva', 3, b.hash, false);
    await lib.studySeen('eva', 3, a.hash, true);
    expect((await lib.studyPhotos()).map((p) => [p.tier, p.number, p.seen])).toEqual([
      [1, 1, false],
      [3, 1, true],
      [3, 2, false],
    ]);
    await lib.studyRemove('eva', 3, 2);
    expect((await lib.studyPhotos()).length).toBe(2);
  });
});
