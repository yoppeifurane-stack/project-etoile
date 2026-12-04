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
