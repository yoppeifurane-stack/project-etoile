/**
 * Adding a player's pictures without file names (docs/11 §4.1.1; T3-14): every picture is put in a
 * family by its shape and transparency, then given a slot in a fixed order within the family by
 * the file time. The confirmation table can change any of them by hand.
 * @see docs/11_art_pipeline.md §3, §4.1.1
 */
import type { ArtSlot } from './crop.ts';
import { EXPRESSIONS, OUTFITS } from './filename.ts';

/** Where a picture goes: a slot and its variant ('' = the base picture). */
export interface ArtTarget {
  readonly slot: ArtSlot;
  readonly variant: string;
}

/** The two families (docs/11 §4.1.1): standing pictures (1:2, transparent) and cards (3:4). */
export type ArtFamily = 'STAND' | 'CARD';

/** The aspect (width ÷ height) bands of the families; anything else is left to the player. */
export const FAMILY_ASPECT = {
  STAND: { min: 0.4, max: 0.6 },
  CARD: { min: 0.65, max: 0.85 },
} as const;

/** The family of a picture, or null (the shape fits neither, or a 1:2 picture is not see-through). */
export function artFamily(width: number, height: number, hasAlpha: boolean): ArtFamily | null {
  if (width <= 0 || height <= 0) return null;
  const r = width / height;
  if (r >= FAMILY_ASPECT.STAND.min && r <= FAMILY_ASPECT.STAND.max)
    return hasAlpha ? 'STAND' : null;
  if (r >= FAMILY_ASPECT.CARD.min && r <= FAMILY_ASPECT.CARD.max) return 'CARD';
  return null;
}

/** An event outfit id: `EVENT_1`, `EVENT_2`, … (docs/11 §3). */
export const eventOutfit = (n: number): string => `EVENT_${n}`;
export const isEventOutfit = (v: string): boolean => /^EVENT_[1-9]\d*$/.test(v);

/** The standing family's order: the base picture (normal face), then the other expressions. */
export const STAND_ORDER: readonly ArtTarget[] = [
  { slot: 'STAND', variant: '' },
  ...EXPRESSIONS.filter((e) => e !== 'NORMAL').map((e) => ({ slot: 'STAND' as const, variant: e })),
];

/** The card family's order: the main picture, the other basic outfits, then event outfits. */
export function cardTarget(i: number): ArtTarget {
  if (i === 0) return { slot: 'MAIN', variant: '' };
  const rest = OUTFITS.filter((o) => o !== 'UNIFORM_HOME');
  if (i <= rest.length) return { slot: 'CARD', variant: rest[i - 1]! };
  return { slot: 'CARD', variant: eventOutfit(i - rest.length) };
}

export interface UnnamedArtFile {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly hasAlpha: boolean;
  /** The file time in ms (creation where the platform tells it, else the last change). */
  readonly time: number;
}

export interface UnnamedAssignment {
  readonly family: ArtFamily | null;
  /** null = not assigned (no family, or more standing pictures than expressions). */
  readonly target: ArtTarget | null;
}

/**
 * The family and slot of each file, in the order given. Within a family the files go by time,
 * then by name (so the result does not depend on the order they were picked in).
 */
export function assignUnnamedArt(files: readonly UnnamedArtFile[]): UnnamedAssignment[] {
  const family = files.map((f) => artFamily(f.width, f.height, f.hasAlpha));
  const out: UnnamedAssignment[] = family.map((fam) => ({ family: fam, target: null }));
  for (const fam of ['STAND', 'CARD'] as const) {
    const idx = files
      .map((_, i) => i)
      .filter((i) => family[i] === fam)
      .sort((a, b) => {
        const fa = files[a]!;
        const fb = files[b]!;
        if (fa.time !== fb.time) return fa.time - fb.time;
        if (fa.name !== fb.name) return fa.name < fb.name ? -1 : 1;
        return a - b;
      });
    idx.forEach((i, k) => {
      const target = fam === 'STAND' ? (STAND_ORDER[k] ?? null) : cardTarget(k);
      out[i] = { family: fam, target };
    });
  }
  return out;
}

/** The choices of the confirmation table's drop-down (enough event outfits for `count` cards). */
export function unnamedChoices(eventCount: number): ArtTarget[] {
  const list: ArtTarget[] = [cardTarget(0)];
  for (let i = 1; i <= OUTFITS.length - 1 + eventCount; i++) list.push(cardTarget(i));
  return [...list, ...MAIN_ORDER, ...STAND_ORDER];
}

/**
 * The stage picture's variants offered by hand (docs/11 §3.2, T6-07): the basic outfits, three
 * free outfits and the expressions. Pairs (`CASUAL.SMILE`) and season outfits come by file name.
 */
export const MAIN_ORDER: readonly ArtTarget[] = [
  ...OUTFITS.map((o) => ({ slot: 'MAIN' as const, variant: o })),
  ...[1, 2, 3].map((n) => ({ slot: 'MAIN' as const, variant: `FREE_${n}` })),
  ...EXPRESSIONS.filter((e) => e !== 'NORMAL').map((e) => ({ slot: 'MAIN' as const, variant: e })),
];

/** The key of a target for selects and clashes (`CARD:PRACTICE`, `MAIN`). */
export const targetKey = (t: ArtTarget): string => (t.variant ? `${t.slot}:${t.variant}` : t.slot);

/** Back from `targetKey` (undefined for '' or an unknown slot). */
export function parseTargetKey(k: string): ArtTarget | undefined {
  const [slot, variant = ''] = k.split(':');
  if (slot !== 'MAIN' && slot !== 'ICON' && slot !== 'CARD' && slot !== 'STAND') return undefined;
  return { slot, variant };
}
