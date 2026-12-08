/**
 * The home's recent pictures (docs/02 §17.5, T21-03): a picture taken in during the last days
 * (`content/ui/feel.json` `homeRecent.days`) and shown on the home fewer than `homeRecent.shows`
 * game days comes before the stage's character, after today's picture and the fixed collab art.
 * Of those, the one shown least (then the newest) goes up, so a batch taken in turns round.
 * The count of shows is this device's own (browser storage), counted once per game day.
 * @see docs/02_gdd.md §17.5, docs/06_ui_ux.md §4.0
 */
import { useEffect, useState } from 'react';
import feelJson from '../../../../content/ui/feel.json';
import type { ArtLibrary } from '../art/library.ts';
import { wholeUrl } from '../art/library.ts';

/** A picture the user took in, with when. */
export interface RecentPicture {
  readonly hash: string;
  readonly url: string;
  /** When it was taken in (ISO). */
  readonly at: string;
}

/** The rule: how many days a picture counts as recent, and how many game days it is shown. */
export interface RecentRule {
  readonly days: number;
  readonly shows: number;
}

/** Each picture's shows on the home, and the game day it was last counted. */
export type ShowLog = Readonly<Record<string, { readonly shows: number; readonly day: string }>>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The rule from `feel.json`. @see docs/02 §17.5 */
export const HOME_RECENT: RecentRule = feelJson.homeRecent;

/**
 * The recent picture the home shows: taken in within `rule.days` of `now`, shown fewer than
 * `rule.shows` days; the fewest shows first, then the newest. Today's own pick stays the same all day.
 * @see docs/02 §17.5
 */
export function recentPicture(items: readonly RecentPicture[], now: number, log: ShowLog, day: string, rule: RecentRule = HOME_RECENT): RecentPicture | undefined {
  const shown = (h: string) => log[h]?.shows ?? 0;
  const live = items.filter((p) => {
    const at = Date.parse(p.at);
    if (!Number.isFinite(at) || now - at > rule.days * DAY_MS || at - now > DAY_MS) return false;
    // Counted today already: still today's picture.
    return log[p.hash]?.day === day || shown(p.hash) < rule.shows;
  });
  const today = live.find((p) => log[p.hash]?.day === day);
  if (today) return today;
  return [...live].sort((a, b) => shown(a.hash) - shown(b.hash) || b.at.localeCompare(a.at) || a.hash.localeCompare(b.hash))[0];
}

/** Counts a show of the picture on this game day (once a day). @see docs/02 §17.5 */
export function countShow(log: ShowLog, hash: string, day: string): ShowLog {
  const e = log[hash];
  if (e?.day === day) return log;
  return { ...log, [hash]: { shows: (e?.shows ?? 0) + 1, day } };
}

const KEY = 'etoile.homeRecent';

function readLog(): ShowLog {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' ? (v as ShowLog) : {};
  } catch {
    return {};
  }
}

function writeLog(log: ShowLog, keep: ReadonlySet<string>): void {
  try {
    // Only the pictures still recent are kept (the log stays small).
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(log).filter(([h]) => keep.has(h)))));
  } catch {
    /* no storage: the count starts again */
  }
}

/** Every picture taken in: the library, the scene photos and the study photos. */
export async function loadRecentPictures(lib: ArtLibrary): Promise<RecentPicture[]> {
  const [assets, scenes, study] = await Promise.all([lib.list(), lib.scenes(), lib.studyPhotos()]);
  return [
    ...assets.map((a) => ({ hash: a.hash, url: wholeUrl(lib, a.hash), at: a.importedAt })),
    ...scenes.map((p) => ({ hash: p.hash, url: lib.sceneUrl(p.hash), at: p.addedAt })),
    ...study.map((p) => ({ hash: p.hash, url: lib.studyUrl(p.hash), at: p.addedAt })),
  ];
}

/**
 * The recent picture for the home on this game day (null while loading or none), counted as shown.
 * @see docs/02 §17.5
 */
export function useRecentPicture(lib: ArtLibrary, day: string, enabled: boolean): RecentPicture | null {
  const [pick, setPick] = useState<RecentPicture | null>(null);
  useEffect(() => {
    if (!enabled) {
      setPick(null);
      return;
    }
    let live = true;
    void loadRecentPictures(lib)
      .then((items) => {
        if (!live) return;
        const log = readLog();
        const p = recentPicture(items, Date.now(), log, day) ?? null;
        setPick(p);
        const keep = new Set(items.filter((i) => Date.now() - Date.parse(i.at) <= HOME_RECENT.days * DAY_MS).map((i) => i.hash));
        writeLog(p ? countShow(log, p.hash, day) : log, keep);
      })
      .catch(() => live && setPick(null));
    return () => {
      live = false;
    };
  }, [lib, day, enabled]);
  return pick;
}
