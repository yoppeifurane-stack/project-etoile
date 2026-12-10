/**
 * The character book (T21-01, docs/02 §17.5): for each main, how many pictures of each kind there
 * are and which places are still empty — base art (the four slots), outfits (one MAIN picture each),
 * memorials (one each), scene photos (one place a spot the save shows), study photos (one place a
 * tier the save shows), the training's photos and its clear images (one row, a place each, at any
 * setting, T24-01), collab pictures (no places: counted only). Pure: the save's part comes from
 * the worker (`AlbumData.book`), the photos from art.db and learning.db.
 * @see docs/02_gdd.md §17.5
 */
import type { BookSaveEntry, SceneCatalog } from '../ipc/protocol.ts';
import { CLEAR_TIER, TRAINING_TIER } from '@etoile/core';
import { studyTiersShown } from './StudyPhotos.tsx';

export const BOOK_KINDS = ['base', 'outfit', 'memorial', 'scene', 'study', 'training', 'collab'] as const;
export type BookKind = (typeof BOOK_KINDS)[number];

/** An empty place: what goes there (a slot, an outfit, a memorial's kind, a spot, a tier). */
export interface BookGap {
  /** The training's row has two: its photo (`training`) and the clear image (`clear`). */
  readonly kind: BookKind | 'clear';
  /** The slot, outfit id, memorial kind, spot id or tier (the training's 5, the clear image's 6). */
  readonly id: string;
  /** Its name to show (the outfit's or the spot's; the others by key in ja.json). */
  readonly name?: string;
}

/** One kind for one character: the pictures, the places filled out of all (none: no places). */
export interface BookRow {
  readonly kind: BookKind;
  readonly pictures: number;
  readonly filled: number;
  readonly places: number | null;
  readonly gaps: readonly BookGap[];
}

export interface BookEntry {
  readonly key: string;
  readonly name: string;
  readonly rows: readonly BookRow[];
  /** Places filled and all places, every kind with places together. */
  readonly filled: number;
  readonly places: number;
}

/** What the book reads of the photos (art.db) and the collab pictures (learning.db). */
export interface BookPhotos {
  readonly scenes: readonly { readonly contentKey: string; readonly venue: string }[];
  readonly study: readonly { readonly contentKey: string; readonly tier: number }[];
  readonly collab: readonly { readonly partner: string; readonly guest: string }[];
}

const BASE_SLOTS = ['MAIN', 'ICON', 'CARD', 'STAND'] as const;

/**
 * The book: the mains in the save's order, each with a row a kind. Only the spots and the study
 * tiers the save's setting shows count (as in the album's tabs).
 * @see docs/02 §17.5
 */
export function bookOf(save: readonly BookSaveEntry[], catalog: SceneCatalog | undefined, photos: BookPhotos): BookEntry[] {
  const venues = catalog?.venues ?? [];
  const tiers = studyTiersShown(catalog?.studyCap ?? 0);
  return save.map((c) => {
    const scenes = photos.scenes.filter((p) => p.contentKey === c.key && venues.some((v) => v.id === p.venue));
    const study = photos.study.filter((p) => p.contentKey === c.key && tiers.includes(p.tier));
    // The training's photos and its clear images (T24-01): one row, a place each, whatever the setting.
    const trained = photos.study.filter((p) => p.contentKey === c.key && p.tier === TRAINING_TIER).length;
    const cleared = photos.study.filter((p) => p.contentKey === c.key && p.tier === CLEAR_TIER).length;
    const rows: BookRow[] = [
      {
        kind: 'base',
        pictures: c.base.length,
        filled: c.base.length,
        places: BASE_SLOTS.length,
        gaps: BASE_SLOTS.filter((s) => !c.base.includes(s)).map((s) => ({ kind: 'base', id: s })),
      },
      {
        kind: 'outfit',
        pictures: c.outfits.filter((o) => o.picture).length,
        filled: c.outfits.filter((o) => o.picture).length,
        places: c.outfits.length,
        gaps: c.outfits.filter((o) => !o.picture).map((o) => ({ kind: 'outfit', id: o.id, name: o.name })),
      },
      {
        kind: 'memorial',
        pictures: c.memorials.filled,
        filled: c.memorials.filled,
        places: c.memorials.filled + c.memorials.empty.length,
        gaps: c.memorials.empty.map((k) => ({ kind: 'memorial', id: k })),
      },
      {
        kind: 'scene',
        pictures: scenes.length,
        filled: venues.filter((v) => scenes.some((p) => p.venue === v.id)).length,
        places: venues.length,
        gaps: venues.filter((v) => !scenes.some((p) => p.venue === v.id)).map((v) => ({ kind: 'scene', id: v.id, name: v.name })),
      },
      {
        kind: 'study',
        pictures: study.length,
        filled: tiers.filter((x) => study.some((p) => p.tier === x)).length,
        places: tiers.length,
        gaps: tiers.filter((x) => !study.some((p) => p.tier === x)).map((x) => ({ kind: 'study', id: String(x) })),
      },
      {
        kind: 'training',
        pictures: trained + cleared,
        filled: (trained > 0 ? 1 : 0) + (cleared > 0 ? 1 : 0),
        places: 2,
        gaps: [...(trained > 0 ? [] : [{ kind: 'training' as const, id: String(TRAINING_TIER) }]), ...(cleared > 0 ? [] : [{ kind: 'clear' as const, id: String(CLEAR_TIER) }])],
      },
      {
        kind: 'collab',
        pictures: photos.collab.filter((r) => r.partner === c.key || r.guest === c.key).length,
        filled: 0,
        places: null,
        gaps: [],
      },
    ];
    // A kind the save does not show (no spots, no study tiers) is left out.
    const shown = rows.filter((r) => r.places !== 0 || r.kind === 'memorial');
    return {
      key: c.key,
      name: c.name,
      rows: shown,
      filled: shown.reduce((n, r) => n + (r.places === null ? 0 : r.filled), 0),
      places: shown.reduce((n, r) => n + (r.places ?? 0), 0),
    };
  });
}
