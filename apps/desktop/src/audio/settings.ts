/**
 * The volumes (docs/12 §7): overall, music, jingles, effects, voices (T17-06) and mute. A setting of this device
 * (not of the save: `game_settings` travels with a save), kept in the app's web storage.
 * @see docs/12_assets.md §7
 */
export interface Volumes {
  readonly master: number;
  readonly bgm: number;
  readonly jingle: number;
  readonly se: number;
  /** The study's voices (docs/12 §10.4, T17-06). */
  readonly voice: number;
  readonly muted: boolean;
  /** The buttons' tap sound (T18-01, on by default); the other sounds stay. */
  readonly tap: boolean;
}

export const DEFAULT_VOLUMES: Volumes = { master: 0.8, bgm: 0.6, jingle: 0.8, se: 0.6, voice: 0.9, muted: false, tap: true };
const KEY = 'etoile.audio.v1';

const clamp = (x: unknown, d: number): number => (typeof x === 'number' && Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : d);

/** The saved volumes (the defaults when none, or when the storage cannot be read). */
export function loadVolumes(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Volumes {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return DEFAULT_VOLUMES;
    const v = JSON.parse(raw) as Partial<Record<keyof Volumes, unknown>>;
    return {
      master: clamp(v.master, DEFAULT_VOLUMES.master),
      bgm: clamp(v.bgm, DEFAULT_VOLUMES.bgm),
      jingle: clamp(v.jingle, DEFAULT_VOLUMES.jingle),
      se: clamp(v.se, DEFAULT_VOLUMES.se),
      voice: clamp(v.voice, DEFAULT_VOLUMES.voice),
      muted: v.muted === true,
      tap: v.tap !== false,
    };
  } catch {
    return DEFAULT_VOLUMES;
  }
}

export function saveVolumes(v: Volumes, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(KEY, JSON.stringify(v));
  } catch {
    // a private window or blocked storage: the volumes last for the session
  }
}
