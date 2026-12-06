/**
 * What the home (the stage, docs/06 §4.0) shows big (ADR-016, T12-00): the one place both Phase 12
 * tracks touch. The home (T12-05) draws what this returns; the collaboration art (T12-10) adds its
 * pictures here — today's picture on the day the goal is met, the favourite as the background.
 * Until then it returns the stage's own picture: whoever stands on the stage, else the memorial.
 *
 * Order: today's picture → the favourite collaboration art (when chosen) → the character → the
 * memorial → nothing. The assistant's guide comes before all of these (decided on the stage).
 * @see docs/06_ui_ux.md §4.0
 * @see docs/adr/ADR-016-phase12-training-and-rewards.md
 */
import type { StageData } from '../ipc/protocol.ts';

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
}

export type HomeBackground =
  | { readonly kind: 'collab'; readonly art: CollabArt; readonly today: boolean }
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
  if (input.character) return { kind: 'character', character: input.character };
  if (input.memorial) return { kind: 'memorial', hash: input.memorial };
  return { kind: 'none' };
}
