/**
 * The slot rows a new main picture writes and the crop files they need (docs/11 §3, §7.2), shared
 * by the visual tab, its bulk add and a picture dropped on a roster row (T3-14).
 * @see docs/11_art_pipeline.md §3, §7.2
 */
import {
  DEFAULT_FOCAL,
  SLOT_WIDTH,
  artWidthFor,
  cropVariant,
  initialCrops,
  type Crop,
  type Focal,
} from '@etoile/core';
import type { VisualSlotInput } from '@etoile/persistence';
import type { ArtAsset, ArtLibrary } from './library.ts';

/** Sizes the screens show (docs/11 §3.1): roster row, match feed, card. */
export const ROSTER_ICON = 28;
export const FEED_ICON = 32;
export const CARD_PX = 112;

/** MAIN with its face centre and the icon and card cut from it. */
export function mainSlots(hash: string, focal: Focal, icon: Crop, card: Crop): VisualSlotInput[] {
  return [
    { slot: 'MAIN', hash, crop: null, focal },
    { slot: 'ICON', hash, crop: icon },
    { slot: 'CARD', hash, crop: card },
  ];
}

/** `mainSlots` with the default face centre and crops. */
export function defaultMainSlots(asset: ArtAsset): VisualSlotInput[] {
  const c = initialCrops(asset.width, asset.height);
  return mainSlots(asset.hash, DEFAULT_FOCAL, c.ICON, c.CARD);
}

/** The crop files of an icon and a card: stored sizes and the ones the screens ask for. */
export function prepareMain(lib: ArtLibrary, hash: string, icon: Crop, card: Crop) {
  return lib.prepare(hash, [
    cropVariant(icon, SLOT_WIDTH.ICON),
    cropVariant(icon, artWidthFor(ROSTER_ICON)),
    cropVariant(icon, artWidthFor(FEED_ICON)),
    cropVariant(card, SLOT_WIDTH.CARD),
    cropVariant(card, artWidthFor(CARD_PX)),
  ]);
}

/** The crop files of the slot rows just saved (MAIN's icon and card, outfit cards). */
export async function prepareSlots(lib: ArtLibrary, slots: readonly VisualSlotInput[]) {
  const icon = slots.find((s) => s.slot === 'ICON' && !s.variant);
  const card = slots.find((s) => s.slot === 'CARD' && !s.variant);
  if (icon?.crop && card?.crop && icon.hash === card.hash)
    await prepareMain(lib, icon.hash, icon.crop, card.crop);
  for (const s of slots)
    if (s.slot === 'CARD' && s.variant && s.crop)
      await lib.prepare(s.hash, [
        cropVariant(s.crop, SLOT_WIDTH.CARD),
        cropVariant(s.crop, artWidthFor(CARD_PX)),
      ]);
}
