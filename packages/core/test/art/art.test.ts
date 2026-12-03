/** Image slots, crops and the import check (docs/11 §3, §4.1, §7.2; T3-12). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ART_LIMITS,
  CROP_ASPECT,
  artFor,
  artWidthFor,
  checkImage,
  clampCrop,
  cropVariant,
  initialCrops,
  inspectImage,
  moveCrop,
  parseCropVariant,
  zoomCrop,
  type Crop,
} from '../../src/index.ts';

const px = (c: Crop, w: number, h: number) => ({ w: c.w * w, h: c.h * h });
const inside = (c: Crop) =>
  c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.w <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9;

describe('crops', () => {
  for (const [w, h] of [
    [1024, 1536],
    [2048, 1024],
    [600, 2400],
    [1000, 1000],
  ] as const) {
    it(`initial frames keep their shape and stay inside (${w}×${h})`, () => {
      for (const focal of [
        [0.5, 0.35],
        [0, 0],
        [1, 1],
        [0.9, 0.1],
      ] as const) {
        const c = initialCrops(w, h, focal);
        for (const slot of ['ICON', 'CARD'] as const) {
          const s = px(c[slot], w, h);
          assert.ok(Math.abs(s.w / s.h - CROP_ASPECT[slot]) < 1e-9, `${slot} aspect`);
          assert.ok(inside(c[slot]), `${slot} inside`);
        }
      }
    });
  }

  it('the icon is centred on the face when there is room', () => {
    const c = initialCrops(1000, 1500, [0.4, 0.3]).ICON;
    assert.ok(Math.abs(c.x + c.w / 2 - 0.4) < 1e-9);
    assert.ok(Math.abs(c.y + c.h / 2 - 0.3) < 1e-9);
  });

  it('the card is as tall as fits with the face near its top', () => {
    const c = initialCrops(1200, 1600, [0.5, 0.3]).CARD;
    assert.ok(Math.abs(c.w - 1) < 1e-9 && Math.abs(c.h - 1) < 1e-9);
    const tall = initialCrops(1000, 3000, [0.5, 0.2]).CARD;
    assert.ok(Math.abs(tall.w - 1) < 1e-9);
    const faceAt = (0.2 - tall.y) / tall.h;
    assert.ok(faceAt > 0.2 && faceAt < 0.35, String(faceAt));
  });

  it('moving and zooming keep the frame inside with its shape', () => {
    const a = CROP_ASPECT.CARD;
    let c = initialCrops(1000, 1400).CARD;
    c = zoomCrop(c, 0.5, 1000, 1400, a);
    c = moveCrop(c, 0.9, -0.9, 1000, 1400, a);
    assert.ok(inside(c));
    assert.ok(Math.abs(c.x + c.w - 1) < 1e-9 && Math.abs(c.y) < 1e-9);
    const big = zoomCrop(c, 10, 1000, 1400, a);
    assert.ok(inside(big));
    const s = px(big, 1000, 1400);
    assert.ok(Math.abs(s.w / s.h - a) < 1e-9);
    const tiny = clampCrop({ x: 0.5, y: 0.5, w: 0.001, h: 0.001 }, 1000, 1400, a);
    assert.ok(px(tiny, 1000, 1400).w >= 32 - 1e-9);
  });

  it('variant names round-trip and stay inside', () => {
    const c = { x: 0.33335, y: 0.1, w: 0.66665, h: 0.5 };
    const v = cropVariant(c, 512);
    const back = parseCropVariant(v)!;
    assert.equal(back.width, 512);
    assert.ok(back.crop.x + back.crop.w <= 1);
    assert.ok(Math.abs(back.crop.y - 0.1) < 1e-4);
    assert.equal(parseCropVariant('orig'), undefined);
    assert.equal(parseCropVariant('c9000_0_2000_100_w64'), undefined);
    assert.equal(parseCropVariant('../x'), undefined);
  });

  it('shown widths come from a few sizes', () => {
    assert.equal(artWidthFor(28), 64);
    assert.equal(artWidthFor(48), 128);
    assert.equal(artWidthFor(112), 256);
    assert.equal(artWidthFor(5000), 1200);
  });

  it('a missing slot uses another slot of the player, then none', () => {
    const main = { hash: 'a', crop: null };
    const card = { hash: 'b', crop: { x: 0, y: 0, w: 1, h: 1 } };
    assert.equal(artFor({ MAIN: main }, 'ICON'), main);
    assert.equal(artFor({ MAIN: main, CARD: card }, 'ICON'), card);
    assert.equal(artFor({}, 'CARD'), undefined);
    assert.equal(artFor(undefined, 'CARD'), undefined);
  });
});

/** A PNG header: signature, IHDR (and optionally tRNS) chunks. */
function pngHeader(w: number, h: number, colorType: number, trns = false): Uint8Array {
  const b: number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => [
    ...u32(data.length),
    ...[...type].map((c) => c.charCodeAt(0)),
    ...data,
    0, 0, 0, 0,
  ]; // prettier-ignore
  b.push(...chunk('IHDR', [...u32(w), ...u32(h), 8, colorType, 0, 0, 0]));
  if (trns) b.push(...chunk('tRNS', [0, 0]));
  b.push(...chunk('IDAT', [0]));
  return new Uint8Array(b);
}

const riff = (chunk: string, body: number[]) =>
  new Uint8Array([
    ...'RIFF'.split('').map((c) => c.charCodeAt(0)), 0, 0, 0, 0,
    ...'WEBP'.split('').map((c) => c.charCodeAt(0)),
    ...chunk.split('').map((c) => c.charCodeAt(0)), 0, 0, 0, 0,
    ...body, ...new Array(16).fill(0),
  ]); // prettier-ignore

describe('the import check', () => {
  it('reads PNG size and transparency', () => {
    assert.deepEqual(inspectImage(pngHeader(1200, 1600, 6)), {
      format: 'png', width: 1200, height: 1600, hasAlpha: true,
    }); // prettier-ignore
    assert.equal(inspectImage(pngHeader(800, 800, 2))!.hasAlpha, false);
    assert.equal(inspectImage(pngHeader(800, 800, 2, true))!.hasAlpha, true);
  });

  it('reads JPEG size from the frame header', () => {
    const app0 = [0xff, 0xe0, 0x00, 0x04, 0x00, 0x00];
    const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, 0x06, 0x40, 0x04, 0xb0, 3, 0, 0, 0, 0, 0, 0];
    const info = inspectImage(new Uint8Array([0xff, 0xd8, ...app0, ...sof, 0, 0, 0]));
    assert.deepEqual(info, { format: 'jpeg', width: 1200, height: 1600, hasAlpha: false });
  });

  it('reads the three WebP kinds', () => {
    // VP8X: flags (alpha 0x10), 3 reserved, width-1 and height-1 as 24-bit little endian.
    const x = riff('VP8X', [0x10, 0, 0, 0, 0xaf, 0x04, 0x00, 0x3f, 0x06, 0x00]);
    assert.deepEqual(inspectImage(x), {
      format: 'webp',
      width: 1200,
      height: 1600,
      hasAlpha: true,
    });
    // VP8L: 0x2f, then 14 bits width-1, 14 bits height-1, 1 bit alpha.
    const bits = 1199 | (1599 << 14) | (1 << 28);
    const l = riff('VP8L', [
      0x2f,
      bits & 255,
      (bits >>> 8) & 255,
      (bits >>> 16) & 255,
      bits >>> 24,
    ]);
    assert.deepEqual(inspectImage(l), {
      format: 'webp',
      width: 1200,
      height: 1600,
      hasAlpha: true,
    });
    const k = riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 0xb0, 0x04, 0x40, 0x06]);
    assert.deepEqual(inspectImage(k), {
      format: 'webp', width: 1200, height: 1600, hasAlpha: false,
    }); // prettier-ignore
  });

  it('rejects other files and judges the size', () => {
    assert.equal(inspectImage(new TextEncoder().encode('GIF89a......')), undefined);
    assert.deepEqual(checkImage(10, undefined).issues, [{ level: 'error', code: 'FORMAT' }]);
    const ok = checkImage(1000, { format: 'png', width: 1200, height: 1600, hasAlpha: false });
    assert.deepEqual(ok.issues, [{ level: 'info', code: 'OPAQUE' }]);
    const small = checkImage(1000, { format: 'png', width: 600, height: 900, hasAlpha: true });
    assert.deepEqual(
      small.issues.map((i) => i.code),
      ['SMALL', 'ALPHA'],
    );
    const bad = checkImage(ART_LIMITS.maxBytes + 1, {
      format: 'jpeg', width: 9000, height: 100, hasAlpha: false,
    }); // prettier-ignore
    assert.deepEqual(
      bad.issues.filter((i) => i.level === 'error').map((i) => i.code),
      ['TOO_LARGE_BYTES', 'TOO_LARGE_SIDE', 'TOO_SMALL'],
    );
  });
});
