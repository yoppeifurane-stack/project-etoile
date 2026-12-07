/**
 * The shapes of `content/assets/*.json` the rules need (structural, so this package has no
 * dependency; the schemas are in `@etoile/content`).
 * @see docs/12_assets.md
 */

export const ASSET_KINDS = ['bg', 'bgm', 'jingle', 'fx'] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

/** The words a file name may use (`vocabulary.json`). §2 */
export interface Vocabulary {
  readonly bg: {
    readonly locations: readonly string[];
    readonly times: readonly string[];
    readonly weathers: readonly string[];
    /** The last word of a landscape background's name (`wide`, AS-12). */
    readonly wide: string;
    readonly near: Readonly<Record<string, string>>;
  };
  readonly bgm: { readonly scenes: readonly string[]; readonly moods: readonly string[]; readonly nearMoods: Readonly<Record<string, readonly string[]>> };
  readonly jingle: { readonly events: readonly string[] };
  readonly fx: { readonly events: readonly string[] };
}

/** One converted file. §4 */
export interface ManifestEntry {
  readonly file: string;
  readonly bytes: number;
  readonly thumb?: string;
  readonly poster?: string;
  readonly width?: number;
  readonly height?: number;
  readonly seconds?: number;
  /** A background's shape (AS-12); an entry without one is told by its size (none: landscape). */
  readonly orientation?: Orientation;
  /**
   * `user`: imported in the app (AS-13; `file` is then a full URL). Used before the app's own
   * files of the same key (docs/12 §10).
   */
  readonly source?: 'user';
}

/** A background's shape, and a screen's (AS-12): portrait is the base (iPhone). */
export type Orientation = 'portrait' | 'landscape';

/** The shape of a background entry. */
export function orientationOf(e: ManifestEntry): Orientation {
  if (e.orientation) return e.orientation;
  if (e.width !== undefined && e.height !== undefined) return e.height > e.width ? 'portrait' : 'landscape';
  return 'landscape';
}

/** `manifest.generated.json`: the entries by kind and key, in the order of their numbers. §4 */
export interface Manifest {
  readonly version: 1;
  readonly totalBytes: number;
  readonly bg: Readonly<Record<string, readonly ManifestEntry[]>>;
  readonly bgm: Readonly<Record<string, readonly ManifestEntry[]>>;
  readonly jingle: Readonly<Record<string, readonly ManifestEntry[]>>;
  readonly fx: Readonly<Record<string, readonly ManifestEntry[]>>;
}

/** `scenes.json`. §5 */
export interface Scenes {
  readonly variables: Readonly<Record<string, { readonly from: string; readonly map: Readonly<Record<string, string>> }>>;
  readonly scenes: Readonly<Record<string, { readonly bg?: string; readonly bgm?: string; readonly jingle?: string; readonly fx?: string }>>;
  readonly first: readonly string[];
}

/** The empty manifest (no asset yet). */
export const EMPTY_MANIFEST: Manifest = { version: 1, totalBytes: 0, bg: {}, bgm: {}, jingle: {}, fx: {} };
