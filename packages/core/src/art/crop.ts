/**
 * Image slots and crops (docs/11 §3, §4.1; T3-12). One imported picture (MAIN) is enough: the
 * face icon (ICON, 1:1) and the card picture (CARD, 3:4) are crops of it. A crop is kept in
 * fractions of the picture (0–1), so it does not depend on the picture's size; the desktop app
 * cuts and shrinks the picture in Rust from the same numbers (`cropVariant`).
 * @see docs/11_art_pipeline.md §3, §4.1, §7.2
 */

export const ART_SLOTS = ['MAIN', 'ICON', 'CARD', 'STAND'] as const;
export type ArtSlot = (typeof ART_SLOTS)[number];

/** The slots cut from MAIN in the crop editor, with their width : height. */
export const CROP_ASPECT = { ICON: 1, CARD: 3 / 4 } as const;
export type CropSlot = keyof typeof CROP_ASPECT;

/** The width a slot is stored at (docs/11 §3: ICON 512×512, CARD 1200×1600). */
export const SLOT_WIDTH: Readonly<Record<CropSlot, number>> = { ICON: 512, CARD: 1200 };

/** A rectangle of the picture in fractions of its width and height. */
export interface Crop {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A point of the picture in fractions (the face centre, docs/11 §4.1 ③). */
export type Focal = readonly [number, number];

/** A slot's picture: the library asset and its crop (null = the whole picture). */
export interface SlotArt {
  readonly hash: string;
  readonly crop: Crop | null;
  /** The face centre (kept with MAIN). */
  readonly focal?: Focal;
}

export type PlayerArt = Partial<Readonly<Record<ArtSlot, SlotArt>>>;

/** Where a missing slot takes its picture from (docs/11 §1: another slot, then generated). */
const FALLBACK: Readonly<Record<ArtSlot, readonly ArtSlot[]>> = {
  ICON: ['ICON', 'CARD', 'MAIN', 'STAND'],
  CARD: ['CARD', 'MAIN', 'STAND', 'ICON'],
  STAND: ['STAND', 'CARD', 'MAIN', 'ICON'],
  MAIN: ['MAIN', 'CARD', 'STAND', 'ICON'],
};

/** The picture to show in `slot`, or undefined (show the generated portrait). @see docs/11 §1 */
export function artFor(art: PlayerArt | undefined, slot: ArtSlot): SlotArt | undefined {
  if (!art) return undefined;
  for (const s of FALLBACK[slot]) {
    const a = art[s];
    if (a) return a;
  }
  return undefined;
}

/** The smallest crop side, in pixels of the picture. */
export const MIN_CROP_PX = 32;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * The crop kept inside the picture with the slot's shape: too big shrinks around its centre,
 * too small grows, then it is pushed back inside.
 */
export function clampCrop(c: Crop, width: number, height: number, aspect: number): Crop {
  // Work in pixels: w px / h px = aspect.
  let hPx = c.h * height;
  const maxH = Math.min(height, width / aspect);
  const minH = Math.min(maxH, Math.max(MIN_CROP_PX, MIN_CROP_PX / aspect));
  hPx = clamp(hPx, minH, maxH);
  const wPx = hPx * aspect;
  const cx = (c.x + c.w / 2) * width;
  const cy = (c.y + c.h / 2) * height;
  const x = clamp(cx - wPx / 2, 0, width - wPx);
  const y = clamp(cy - hPx / 2, 0, height - hPx);
  return { x: x / width, y: y / height, w: wPx / width, h: hPx / height };
}

/** The crop moved by (dx, dy) fractions of the picture, kept inside. */
export function moveCrop(
  c: Crop,
  dx: number,
  dy: number,
  width: number,
  height: number,
  aspect: number,
): Crop {
  return clampCrop({ ...c, x: c.x + dx, y: c.y + dy }, width, height, aspect);
}

/** The crop scaled around its centre (factor > 1 shows more of the picture). */
export function zoomCrop(
  c: Crop,
  factor: number,
  width: number,
  height: number,
  aspect: number,
): Crop {
  const w = c.w * factor;
  const h = c.h * factor;
  return clampCrop({ x: c.x + (c.w - w) / 2, y: c.y + (c.h - h) / 2, w, h }, width, height, aspect);
}

/** The share of the picture's shorter side the icon takes at first. */
const ICON_SHARE = 0.4;
/** Where the face sits from the top of the card at first. */
const CARD_FACE_AT = 0.28;
/** The face centre assumed before the user marks it: the middle, a little above centre. */
export const DEFAULT_FOCAL: Focal = [0.5, 0.35];

/**
 * The first ICON and CARD frames from the face centre (docs/11 §4.1 ③: marking the face once
 * places every frame): the icon around the face, the card as tall as fits with the face near its
 * top.
 */
export function initialCrops(
  width: number,
  height: number,
  focal: Focal = DEFAULT_FOCAL,
): Record<CropSlot, Crop> {
  const fx = focal[0] * width;
  const fy = focal[1] * height;
  const side = ICON_SHARE * Math.min(width, height);
  const icon = clampCrop(
    { x: (fx - side / 2) / width, y: (fy - side / 2) / height, w: side / width, h: side / height },
    width,
    height,
    CROP_ASPECT.ICON,
  );
  const cardH = Math.min(height, width / CROP_ASPECT.CARD);
  const cardW = cardH * CROP_ASPECT.CARD;
  const card = clampCrop(
    {
      x: (fx - cardW / 2) / width,
      y: (fy - CARD_FACE_AT * cardH) / height,
      w: cardW / width,
      h: cardH / height,
    },
    width,
    height,
    CROP_ASPECT.CARD,
  );
  return { ICON: icon, CARD: card };
}

/** Crop numbers in the protocol are 1/10000 of the picture. */
const UNIT = 10000;

/** The widths shown pictures are made at (few, so the shrunk files are shared). */
export const ART_WIDTHS = [64, 128, 256, 512, 1200] as const;

/** The stored width for a picture shown `px` wide (at twice the pixels for sharp screens). */
export function artWidthFor(px: number): number {
  return ART_WIDTHS.find((w) => w >= px * 2) ?? ART_WIDTHS[ART_WIDTHS.length - 1]!;
}

/**
 * The library variant name of a crop at a width (`etoile-art://<hash>/<variant>`, docs/11 §7.2):
 * `c<x>_<y>_<w>_<h>_w<width>`, the rectangle in 1/10000 of the picture. `orig` is the picture.
 */
export function cropVariant(c: Crop, width: number): string {
  const n = (v: number) => Math.round(clamp(v, 0, 1) * UNIT);
  const x = n(c.x);
  const y = n(c.y);
  // Rounding must not push the rectangle past the edge.
  const w = Math.max(1, Math.min(n(c.w), UNIT - x));
  const h = Math.max(1, Math.min(n(c.h), UNIT - y));
  return `c${x}_${y}_${w}_${h}_w${Math.round(width)}`;
}

/** The crop and width a variant name stands for (undefined for `orig` or a bad name). */
export function parseCropVariant(v: string): { crop: Crop; width: number } | undefined {
  const m = /^c(\d+)_(\d+)_(\d+)_(\d+)_w(\d+)$/.exec(v);
  if (!m) return undefined;
  const [x, y, w, h, width] = m.slice(1).map(Number) as [number, number, number, number, number];
  if (w === 0 || h === 0 || x + w > UNIT || y + h > UNIT) return undefined;
  return { crop: { x: x / UNIT, y: y / UNIT, w: w / UNIT, h: h / UNIT }, width };
}
