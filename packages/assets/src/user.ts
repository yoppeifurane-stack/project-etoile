/**
 * Imported assets (AS-13, docs/12 §10): what the app's library keeps (art.db `user_assets`) and
 * how it joins the bundled manifest — each key's imported entries before the app's own, so the
 * resolvers (`resolve.ts`) use them first and fall back the same way over both.
 * @see docs/12_assets.md §10
 */
import { ASSET_KINDS, type AssetKind, type Manifest, type ManifestEntry, type Orientation } from './types.ts';

/**
 * What the user can import: the scenes' kinds and the study voices (ADR-023, docs/12 §10.4,
 * T17-06). A voice is not a scene asset: it never joins the manifest.
 */
export const USER_KINDS = [...ASSET_KINDS, 'voice'] as const;
export type UserKind = (typeof USER_KINDS)[number];

/** One imported asset, as the library lists it (the Rust `UserAsset`). */
export interface UserAssetRow {
  readonly kind: UserKind;
  /** The name's key (docs/12 §2, without the number and `_wide`). */
  readonly key: string;
  readonly number: number;
  readonly hash: string;
  readonly ext: string;
  readonly width?: number | null;
  readonly height?: number | null;
  readonly orientation?: Orientation | null;
  readonly bytes: number;
  readonly seconds?: number | null;
  /** An effect video has a still of its first frame. */
  readonly poster: boolean;
  readonly addedAt: string;
}

/** The URL of an imported file: the file itself, its thumbnail, or a video's still. */
export type UserAssetUrl = (hash: string, variant: 'asset' | 'asset-thumb' | 'asset-poster') => string;

/** An imported asset as a manifest entry (its file a full URL). */
export function userEntry(r: UserAssetRow, url: UserAssetUrl): ManifestEntry {
  return {
    file: url(r.hash, 'asset'),
    bytes: r.bytes,
    source: 'user',
    ...(r.kind === 'bg' ? { thumb: url(r.hash, 'asset-thumb') } : {}),
    ...(r.kind === 'fx' && r.poster ? { poster: url(r.hash, 'asset-poster') } : {}),
    ...(r.width ? { width: r.width } : {}),
    ...(r.height ? { height: r.height } : {}),
    ...(r.seconds ? { seconds: r.seconds } : {}),
    ...(r.orientation ? { orientation: r.orientation } : {}),
  };
}

/**
 * The bundled manifest with the imported assets joined: each key lists its imported entries first
 * (by number), then the app's own. The app's manifest is not changed.
 * @see docs/12 §10
 */
export function withUserAssets(m: Manifest, rows: readonly UserAssetRow[], url: UserAssetUrl): Manifest {
  if (rows.length === 0) return m;
  const out = { ...m } as { -readonly [K in keyof Manifest]: Manifest[K] };
  for (const kind of ASSET_KINDS) {
    const mine = rows.filter((r) => r.kind === kind);
    if (mine.length === 0) continue;
    const table: Record<string, ManifestEntry[]> = {};
    for (const [k, list] of Object.entries(m[kind])) table[k] = [...list];
    const keys = [...new Set(mine.map((r) => r.key))].sort();
    for (const key of keys) {
      const entries = mine
        .filter((r) => r.key === key)
        .sort((a, b) => a.number - b.number)
        .map((r) => userEntry(r, url));
      table[key] = [...entries, ...(m[kind][key] ?? [])];
    }
    out[kind] = table;
  }
  return out;
}

/** Whether a key has imported entries in a (joined) manifest. */
export function hasUser(m: Manifest, kind: AssetKind, key: string): boolean {
  return (m[kind][key] ?? []).some((e) => e.source === 'user');
}

/** Whether a key has app entries in a (joined) manifest. */
export function hasApp(m: Manifest, kind: AssetKind, key: string): boolean {
  return (m[kind][key] ?? []).some((e) => e.source !== 'user');
}

/** The formats an imported file may have, by kind (AS-13). */
export const USER_FORMATS: Readonly<Record<UserKind, readonly string[]>> = {
  bg: ['png', 'jpeg', 'webp'],
  bgm: ['mp3', 'm4a', 'wav'],
  jingle: ['mp3', 'm4a', 'wav'],
  fx: ['mp4', 'mov'],
  voice: ['mp3', 'm4a', 'ogg', 'wav'],
};

/** The largest file taken per kind, in MB (AS-13). */
export const USER_MAX_MB: Readonly<Record<UserKind, number>> = { bg: 30, bgm: 25, jingle: 25, fx: 30, voice: 25 };

/** A sound's or video's format by its first bytes (as the Rust layer reads it), or undefined. */
export function sniffMedia(b: Uint8Array): 'mp3' | 'm4a' | 'ogg' | 'wav' | 'mp4' | 'mov' | undefined {
  if (b.length < 12) return undefined;
  const s = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (s(0, 4) === 'OggS') return 'ogg';
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WAVE') return 'wav';
  if (s(0, 3) === 'ID3' || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0)) return 'mp3';
  if (s(4, 8) === 'ftyp') {
    const brand = s(8, 12);
    return brand === 'M4A ' || brand === 'M4B ' ? 'm4a' : brand === 'qt  ' ? 'mov' : 'mp4';
  }
  return undefined;
}

/** The study's voice scenes (docs/12 §10.4): no voice for the act lines. */
export const STUDY_VOICE_SCENES = ['start', 'right', 'streak5', 'streak10', 'wrong', 'toast', 'end'] as const;
export type StudyVoiceScene = (typeof STUDY_VOICE_SCENES)[number];

/** A study voice's key: `<character>_<scene>` (`eva_streak5`). */
export function studyVoiceKey(character: string, scene: StudyVoiceScene): string {
  return `${character}_${scene}`;
}

/** Whether a scene of the study has a voice slot. */
export const isStudyVoiceScene = (scene: string): scene is StudyVoiceScene => (STUDY_VOICE_SCENES as readonly string[]).includes(scene);

/**
 * The voice slots outside the study (docs/12 §10.4, T21-04): the home's line, a big play's cut-in,
 * the MVP and the win. The same `<character>_<scene>` key and the same turn as the study's.
 */
export const STAGE_VOICE_SCENES = ['home', 'cutin', 'mvp', 'win'] as const;
export type StageVoiceScene = (typeof STAGE_VOICE_SCENES)[number];

/** Every voice slot of a character, the study's first. */
export const VOICE_SCENES = [...STUDY_VOICE_SCENES, ...STAGE_VOICE_SCENES] as const;
export type VoiceScene = (typeof VOICE_SCENES)[number];

/** A voice's key: `<character>_<scene>` (`eva_win`). @see docs/12 §10.4 */
export function voiceKey(character: string, scene: VoiceScene): string {
  return `${character}_${scene}`;
}

/** Whether a scene has a voice slot. */
export const isVoiceScene = (scene: string): scene is VoiceScene => (VOICE_SCENES as readonly string[]).includes(scene);

/**
 * The voice to play for a key (docs/12 §10.4): in turn by number, the one after the last played —
 * so never the last one again unless it is the only one. Undefined when the key has none.
 * @see docs/12 §10.4
 */
export function nextStudyVoice(rows: readonly UserAssetRow[], key: string, last?: number): UserAssetRow | undefined {
  const mine = rows.filter((r) => r.kind === 'voice' && r.key === key).sort((a, b) => a.number - b.number);
  if (mine.length === 0) return undefined;
  return mine.find((r) => last !== undefined && r.number > last) ?? mine[0];
}
