/**
 * What the home (the stage, docs/06 §4.0) shows big (ADR-016, T12-00): the one place both Phase 12
 * tracks touch. The home (T12-05) draws what this returns; the collaboration art (T12-10) adds its
 * pictures here — today's picture on the day the goal is met, the favourite as the background.
 * Until then it returns the stage's own picture: whoever stands on the stage, else the memorial.
 *
 * Order: today's picture → the favourite collaboration art (when chosen) → a picture taken in
 * lately (T21-03, `home/recent.ts`) → the character → the memorial → nothing. The assistant's guide comes before all of these (decided on the stage).
 * @see docs/06_ui_ux.md §4.0
 * @see docs/adr/ADR-016-phase12-training-and-rewards.md
 */
import { useSyncExternalStore } from 'react';
import type { StageData } from '../ipc/protocol.ts';
import type { CollabRequestRow } from '@etoile/persistence';

/** A finished collaboration picture (T12-10; the file under `<user data>/art/collab/`). */
export interface CollabArt {
  readonly requestId: number;
  /** The picture's hash (`collab_requests.art_hash`). */
  readonly hash: string;
  /** Where the picture is served from (the collaboration track makes it). */
  readonly url: string;
  /** The two in it (content ids), for the alt text. */
  readonly partner: string;
  readonly guest: string;
}

/** Who stands on the stage: the character, or the figure of the event playing. */
export type HomeFigure = Pick<NonNullable<StageData['character']>, 'name' | 'portrait' | 'art' | 'jersey'>;

/** What the home is given to choose from. */
export interface HomeBackgroundInput {
  /** Whoever stands on the stage today. */
  readonly character?: HomeFigure;
  /** The memorial picture hung on the stage (art library hash). */
  readonly memorial?: string;
  /** The collaboration art (T12-10): filled in by the collaboration track. */
  readonly collab?: {
    /** Today's picture, shown big on the day the goal is met. */
    readonly today?: CollabArt;
    /** The favourite, shown when the player chose it as the home's background. */
    readonly favorite?: CollabArt;
  };
  /** A picture the user took in lately (T21-03, docs/02 §17.5), turned round by `home/recent.ts`. */
  readonly recent?: { readonly hash: string; readonly url: string };
}

export type HomeBackground =
  | { readonly kind: 'collab'; readonly art: CollabArt; readonly today: boolean }
  | { readonly kind: 'recent'; readonly art: { readonly hash: string; readonly url: string } }
  | { readonly kind: 'character'; readonly character: HomeFigure }
  | { readonly kind: 'memorial'; readonly hash: string }
  | { readonly kind: 'none' };

/**
 * What the home shows big today.
 * @see docs/06_ui_ux.md §4.0
 */
export function homeBackground(input: HomeBackgroundInput): HomeBackground {
  if (input.collab?.today) return { kind: 'collab', art: input.collab.today, today: true };
  if (input.collab?.favorite) return { kind: 'collab', art: input.collab.favorite, today: false };
  if (input.recent) return { kind: 'recent', art: input.recent };
  if (input.character) return { kind: 'character', character: input.character };
  if (input.memorial) return { kind: 'memorial', hash: input.memorial };
  return { kind: 'none' };
}

/** The collaboration art the home is given (T12-10): today's picture and the fixed one. */
export interface HomeCollab {
  readonly today?: CollabArt;
  readonly favorite?: CollabArt;
}

/** A finished request as the home's picture (undefined: no picture yet). */
export function collabArtOf(r: CollabRequestRow | undefined, urlOf: (hash: string) => string): CollabArt | undefined {
  if (!r?.artHash) return undefined;
  return { requestId: r.requestId, hash: r.artHash, url: urlOf(r.artHash), partner: r.partner, guest: r.guest };
}

/**
 * What learning.db says the home shows (T12-10): today's picture (picked when the day's goal was
 * met, `learning/api.ts` `todayArt`) and the picture fixed as the background (`favorite`).
 * @see docs/02_gdd.md §10.11
 */
export async function loadHomeCollab(
  api: { collab(): Promise<{ readonly requests: readonly CollabRequestRow[] }>; todayArt(): Promise<{ readonly request: CollabRequestRow } | null> },
  urlOf: (hash: string) => string,
): Promise<HomeCollab> {
  const [view, today] = await Promise.all([api.collab(), api.todayArt()]);
  const t = collabArtOf(today?.request, urlOf);
  const f = collabArtOf(
    view.requests.find((r) => r.favorite && r.artHash),
    urlOf,
  );
  return { ...(t ? { today: t } : {}), ...(f ? { favorite: f } : {}) };
}

// The home's collaboration art, kept here so the learning screen (which picks today's picture and
// fixes the favourite) and the home (which draws it) need not pass it through the app.
let current: HomeCollab = {};
const listeners = new Set<() => void>();

/** Sets what the home shows of the collaboration art. */
export function setHomeCollab(c: HomeCollab): void {
  current = c;
  for (const l of listeners) l();
}

/** Loads it from learning.db and sets it (errors leave it as it was). */
export async function refreshHomeCollab(api: Parameters<typeof loadHomeCollab>[0], urlOf: (hash: string) => string): Promise<HomeCollab> {
  const c = await loadHomeCollab(api, urlOf);
  setHomeCollab(c);
  return c;
}

/** The collaboration art for the home (T12-10). */
export function useHomeCollab(): HomeCollab {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
