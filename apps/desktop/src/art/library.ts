/**
 * The art library as the screens see it (docs/11 §7; T3-12). In the desktop app the pictures are
 * files that Rust keeps (`src-tauri/src/art.rs`) and serves as `etoile-art://<hash>/<variant>`;
 * the screens never see a path. The browser preview keeps them in memory (a reload forgets them)
 * and crops on screen.
 * @see docs/11_art_pipeline.md §7
 */
import { createContext, useContext } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  ART_WIDTHS,
  CLEAR_TIER,
  checkImage,
  cropVariant,
  inspectImage,
  type ArtFormat,
  type PromptTemplate,
} from '@etoile/core';
import { sniffMedia, USER_FORMATS, USER_MAX_MB, type UserAssetRow, type UserKind } from '@etoile/assets';
import { isMobile } from '../platform.ts';

/** A picture in the library (art.db `art_assets`). */
export interface ArtAsset {
  readonly hash: string;
  readonly originalName?: string | null;
  readonly format: ArtFormat;
  readonly width: number;
  readonly height: number;
  readonly hasAlpha: boolean;
  readonly bytes: number;
  readonly importedAt: string;
}

/** One picture of a unique character kept in the library (art.db `character_art_presets`, T9-08). */
export interface CharacterPreset {
  readonly slot: 'MAIN' | 'ICON' | 'CARD' | 'STAND';
  /** '' = the base picture. */
  readonly variant: string;
  readonly hash: string;
  /** The crop as JSON (`Crop`), or null for the whole picture. */
  readonly cropJson: string | null;
  readonly updatedAt: string;
}

export interface ArtLibrary {
  /** Checks and stores a picture; the same file twice is stored once. */
  import(name: string, bytes: Uint8Array, now: string): Promise<ArtAsset>;
  get(hash: string): Promise<ArtAsset | undefined>;
  /** The address of `orig` or a crop variant (`cropVariant` in core). */
  url(hash: string, variant: string): string;
  /** Whether `url` serves crops (the desktop app); otherwise the screen crops the original. */
  readonly servesCrops: boolean;
  /** Makes the crop files now (docs/11 §7.2: made in Rust when saved). */
  prepare(hash: string, variants: readonly string[]): Promise<void>;
  /** Every picture, newest first (the unused-pictures list, docs/11 §7.2). */
  list(): Promise<ArtAsset[]>;
  /** The user's prompt templates (docs/11 §5.2; the built-in ones are in core). */
  templates(): Promise<PromptTemplate[]>;
  /** Adds (id ≤ 0) or replaces a template; returns its id. */
  saveTemplate(t: PromptTemplate): Promise<number>;
  deleteTemplate(id: number): Promise<void>;
  /** A unique character's pictures, shared by every save and carried in the zip (T9-08). */
  presets(key: string): Promise<CharacterPreset[]>;
  setPreset(key: string, preset: CharacterPreset): Promise<void>;
  deletePreset(key: string, slot: CharacterPreset['slot'], variant: string): Promise<void>;
  /** Stores a collab picture under `art/collab/` (docs/11 §11, T12-09; not in the ledger). */
  collabImport(bytes: Uint8Array): Promise<CollabArt>;
  /** A collab picture's address. */
  collabUrl(hash: string): string;
  /**
   * Writes a request's reference pictures to `collab_refs/<request>/` (the Files app on iPhone);
   * the folder's path, or null where there is no folder (the browser preview).
   */
  exportCollabRefs(request: number, files: readonly { readonly name: string; readonly hash: string }[]): Promise<string | null>;
  /**
   * Stores a scene photo under `art/scenes/` and numbers it in art.db `scene_photos` (ADR-018,
   * docs/11 §12, T13-03): the number given when free, else the next one.
   */
  sceneImport(bytes: Uint8Array, key: string, venue: string, number: number | undefined, now: string): Promise<ScenePhoto>;
  /** Every scene photo, by character, place and number. */
  scenes(): Promise<ScenePhoto[]>;
  /** Marks a photo seen; with `reset` the pair's others are unseen first (all had been seen). */
  sceneSeen(key: string, venue: string, hash: string, reset: boolean): Promise<void>;
  /** Takes a photo off the ledger. */
  sceneRemove(key: string, venue: string, number: number): Promise<void>;
  /** A scene photo's address. */
  sceneUrl(hash: string): string;
  /**
   * Writes a character's reference pictures (library originals or scene photos) to
   * `scene_refs/<key>/` (T13-04; the Files app on iPhone); the folder, or null without one.
   */
  exportSceneRefs(key: string, files: readonly { readonly name: string; readonly hash: string }[]): Promise<string | null>;
  /**
   * Stores a study photo under `art/study/` and numbers it per character and tier in art.db
   * `study_photos` (ADR-023, docs/11 §13, T17-01): the number given when free, else the next one.
   */
  studyImport(bytes: Uint8Array, key: string, tier: number, number: number | undefined, now: string): Promise<StudyPhoto>;
  /** Every study photo, by character, tier and number. */
  studyPhotos(): Promise<StudyPhoto[]>;
  /** Marks a study photo seen; with `reset` the tier's others are unseen first (all had been seen). */
  studySeen(key: string, tier: number, hash: string, reset: boolean): Promise<void>;
  /** Takes a study photo off the ledger. */
  studyRemove(key: string, tier: number, number: number): Promise<void>;
  /** A study photo's address. */
  studyUrl(hash: string): string;
  /**
   * Imports an asset under a key (AS-13, docs/12 §10): a background converted to WebP 2560 px with
   * a 480 px thumbnail, a sound or video kept as it is; numbered after the key's last one unless
   * `number` is free.
   */
  assetImport(kind: UserKind, key: string, bytes: Uint8Array, opts: { readonly now: string; readonly number?: number; readonly seconds?: number }): Promise<UserAssetRow>;
  /** Stores an effect video's first frame (a picture) as its still. */
  assetPoster(hash: string, bytes: Uint8Array): Promise<void>;
  /** Every imported asset, by kind, key and number. */
  assets(): Promise<UserAssetRow[]>;
  /** Takes one imported asset off. */
  assetRemove(kind: UserKind, key: string, number: number): Promise<void>;
  /** Back to the app's standard for a key (every import under it taken off). */
  assetClear(kind: UserKind, key: string): Promise<void>;
  /** An imported file's address: the file, its thumbnail, or a video's still. */
  assetUrl(hash: string, variant: 'asset' | 'asset-thumb' | 'asset-poster'): string;
}

/** A scene photo (art.db `scene_photos`, T13-03), shared by every save. */
export interface ScenePhoto {
  readonly contentKey: string;
  readonly venue: string;
  readonly number: number;
  readonly hash: string;
  readonly ext: string;
  readonly seen: boolean;
  readonly addedAt: string;
}

/** A study photo (art.db `study_photos`, T17-01), shared by every save. */
export interface StudyPhoto {
  readonly contentKey: string;
  readonly tier: number;
  readonly number: number;
  readonly hash: string;
  readonly ext: string;
  readonly seen: boolean;
  readonly addedAt: string;
}

/** A stored collab picture (T12-09). */
export interface CollabArt {
  readonly hash: string;
  readonly format: ArtFormat;
  readonly width: number;
  readonly height: number;
}

/** The custom protocol's address (as Tauri's convertFileSrc writes it, without escaping '/'). */
function protocolUrl(hash: string, variant: string): string {
  const path = `${encodeURIComponent(hash)}/${encodeURIComponent(variant)}`;
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  return /Windows|Android/.test(ua)
    ? `http://etoile-art.localhost/${path}`
    : `etoile-art://localhost/${path}`;
}

/** The desktop app's library (Rust commands `art_*`, protocol `etoile-art`). */
export function tauriArtLibrary(): ArtLibrary {
  return {
    servesCrops: true,
    import: (name, bytes, now) =>
      invoke<ArtAsset>('art_import', bytes, {
        headers: { 'x-art-name': encodeURIComponent(name), 'x-art-now': now },
      }),
    get: async (hash) => (await invoke<ArtAsset | null>('art_get', { hash })) ?? undefined,
    url: protocolUrl,
    prepare: (hash, variants) => invoke('art_prepare', { hash, variants: [...variants] }),
    list: () => invoke<ArtAsset[]>('art_list'),
    templates: () => invoke<PromptTemplate[]>('art_templates'),
    saveTemplate: (template) => invoke<number>('art_template_save', { template }),
    deleteTemplate: (id) => invoke('art_template_delete', { id }),
    presets: (key) => invoke<CharacterPreset[]>('art_presets', { key }),
    setPreset: (key, preset) => invoke('art_preset_set', { key, preset }),
    deletePreset: (key, slot, variant) => invoke('art_preset_delete', { key, slot, variant }),
    collabImport: (bytes) => invoke<CollabArt>('collab_import', bytes),
    collabUrl: (hash) => protocolUrl(hash, 'collab'),
    exportCollabRefs: (request, files) => invoke<string>('collab_export_refs', { request, files: files.map((f) => ({ name: f.name, hash: f.hash })) }),
    sceneImport: (bytes, key, venue, number, now) =>
      invoke<ScenePhoto>('scene_import', bytes, {
        headers: { 'x-scene-key': key, 'x-scene-venue': venue, 'x-scene-now': now, ...(number !== undefined ? { 'x-scene-number': String(number) } : {}) },
      }),
    scenes: () => invoke<ScenePhoto[]>('scene_list'),
    sceneSeen: (key, venue, hash, reset) => invoke('scene_seen', { key, venue, hash, reset }),
    sceneRemove: (key, venue, number) => invoke('scene_remove', { key, venue, number }),
    sceneUrl: (hash) => protocolUrl(hash, 'scenes'),
    exportSceneRefs: (key, files) => invoke<string>('scene_export_refs', { key, files: files.map((f) => ({ name: f.name, hash: f.hash })) }),
    studyImport: (bytes, key, tier, number, now) =>
      invoke<StudyPhoto>('study_import', bytes, {
        headers: { 'x-study-key': key, 'x-study-tier': String(tier), 'x-study-now': now, ...(number !== undefined ? { 'x-study-number': String(number) } : {}) },
      }),
    studyPhotos: () => invoke<StudyPhoto[]>('study_list'),
    studySeen: (key, tier, hash, reset) => invoke('study_seen', { key, tier, hash, reset }),
    studyRemove: (key, tier, number) => invoke('study_remove', { key, tier, number }),
    studyUrl: (hash) => protocolUrl(hash, 'study'),
    assetImport: (kind, key, bytes, opts) =>
      invoke<UserAssetRow>('asset_import', bytes, {
        headers: {
          'x-asset-kind': kind,
          'x-asset-key': key,
          'x-asset-now': opts.now,
          ...(opts.number !== undefined ? { 'x-asset-number': String(opts.number) } : {}),
          ...(opts.seconds !== undefined && Number.isFinite(opts.seconds) ? { 'x-asset-seconds': String(opts.seconds) } : {}),
        },
      }),
    assetPoster: (hash, bytes) => invoke('asset_poster', bytes, { headers: { 'x-asset-hash': hash } }),
    assets: () => invoke<UserAssetRow[]>('asset_list'),
    assetRemove: (kind, key, number) => invoke('asset_remove', { kind, key, number }),
    assetClear: (kind, key) => invoke('asset_clear', { kind, key }),
    assetUrl: protocolUrl,
  };
}

const MIME: Readonly<Record<ArtFormat, string>> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

async function sha256(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function dataUrl(bytes: Uint8Array, type: string): string {
  if (typeof URL.createObjectURL === 'function')
    return URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return `data:${type};base64,${btoa(s)}`;
}

/** The browser preview's library: in memory, the header check only, no shrinking. */
export function memoryArtLibrary(): ArtLibrary {
  const assets = new Map<string, { asset: ArtAsset; url: string }>();
  const templates = new Map<number, PromptTemplate>();
  const presets = new Map<string, CharacterPreset>();
  const collab = new Map<string, string>();
  const scenes: ScenePhoto[] = [];
  const sceneUrls = new Map<string, string>();
  const study: StudyPhoto[] = [];
  const studyUrls = new Map<string, string>();
  const userAssets: UserAssetRow[] = [];
  const assetUrls = new Map<string, string>();
  const presetKey = (key: string, slot: string, variant: string) => `${key}\u0000${slot}\u0000${variant}`;
  let nextTemplate = 1;
  return {
    servesCrops: false,
    import: async (name, bytes, now) => {
      const { info, issues } = checkImage(bytes.length, inspectImage(bytes));
      const error = issues.find((i) => i.level === 'error');
      if (!info || error) throw new Error(`picture refused: ${error?.code ?? 'FORMAT'}`);
      const hash = await sha256(bytes);
      const known = assets.get(hash);
      if (known) return known.asset;
      const asset: ArtAsset = {
        hash,
        originalName: name,
        format: info.format,
        width: info.width,
        height: info.height,
        hasAlpha: info.hasAlpha,
        bytes: bytes.length,
        importedAt: now,
      };
      assets.set(hash, { asset, url: dataUrl(bytes, MIME[info.format]) });
      return asset;
    },
    get: async (hash) => assets.get(hash)?.asset,
    url: (hash) => assets.get(hash)?.url ?? '',
    prepare: async () => {},
    list: async () =>
      [...assets.values()]
        .map((a) => a.asset)
        .sort((a, b) => (a.importedAt < b.importedAt ? 1 : -1)),
    templates: async () => [...templates.values()],
    saveTemplate: async (t) => {
      const id = t.id > 0 ? t.id : nextTemplate++;
      if (t.id > 0 && !templates.has(id)) throw new Error(`no template ${id}`);
      templates.set(id, { ...t, id, isDefault: false });
      return id;
    },
    deleteTemplate: async (id) => {
      templates.delete(id);
    },
    presets: async (key) =>
      [...presets.entries()]
        .filter(([k]) => k.startsWith(`${key}\u0000`))
        .map(([, p]) => p)
        .sort((a, b) => (a.slot === b.slot ? (a.variant < b.variant ? -1 : 1) : a.slot < b.slot ? -1 : 1)),
    setPreset: async (key, p) => {
      if (!assets.has(p.hash)) throw new Error(`no picture ${p.hash}`);
      presets.set(presetKey(key, p.slot, p.variant), p);
    },
    deletePreset: async (key, slot, variant) => {
      presets.delete(presetKey(key, slot, variant));
    },
    collabImport: async (bytes) => {
      const { info, issues } = checkImage(bytes.length, inspectImage(bytes));
      const error = issues.find((i) => i.level === 'error');
      if (!info || error) throw new Error(`picture refused: ${error?.code ?? 'FORMAT'}`);
      const hash = await sha256(bytes);
      if (!collab.has(hash)) collab.set(hash, dataUrl(bytes, MIME[info.format]));
      return { hash, format: info.format, width: info.width, height: info.height };
    },
    collabUrl: (hash) => collab.get(hash) ?? '',
    exportCollabRefs: async () => null,
    sceneImport: async (bytes, key, venue, number, now) => {
      const { info, issues } = checkImage(bytes.length, inspectImage(bytes));
      const error = issues.find((i) => i.level === 'error');
      if (!info || error) throw new Error(`picture refused: ${error?.code ?? 'FORMAT'}`);
      const hash = await sha256(bytes);
      const pair = scenes.filter((p) => p.contentKey === key && p.venue === venue);
      const known = pair.find((p) => p.hash === hash);
      if (known) return known;
      if (!sceneUrls.has(hash)) sceneUrls.set(hash, dataUrl(bytes, MIME[info.format]));
      const free = number !== undefined && number > 0 && !pair.some((p) => p.number === number);
      const n = free ? number : Math.max(0, ...pair.map((p) => p.number)) + 1;
      const photo: ScenePhoto = { contentKey: key, venue, number: n, hash, ext: info.format, seen: false, addedAt: now };
      scenes.push(photo);
      return photo;
    },
    scenes: async () =>
      [...scenes].sort((a, b) => (a.contentKey !== b.contentKey ? (a.contentKey < b.contentKey ? -1 : 1) : a.venue !== b.venue ? (a.venue < b.venue ? -1 : 1) : a.number - b.number)),
    sceneSeen: async (key, venue, hash, reset) => {
      scenes.forEach((p, i) => {
        if (p.contentKey !== key || p.venue !== venue) return;
        const seen = p.hash === hash ? true : reset ? false : p.seen;
        scenes[i] = { ...p, seen };
      });
    },
    sceneRemove: async (key, venue, number) => {
      const i = scenes.findIndex((p) => p.contentKey === key && p.venue === venue && p.number === number);
      if (i >= 0) scenes.splice(i, 1);
    },
    sceneUrl: (hash) => sceneUrls.get(hash) ?? '',
    exportSceneRefs: async () => null,
    studyImport: async (bytes, key, tier, number, now) => {
      if (!Number.isInteger(tier) || tier < 1 || tier > CLEAR_TIER) throw new Error(`not a tier: ${tier}`);
      const { info, issues } = checkImage(bytes.length, inspectImage(bytes));
      const error = issues.find((i) => i.level === 'error');
      if (!info || error) throw new Error(`picture refused: ${error?.code ?? 'FORMAT'}`);
      const hash = await sha256(bytes);
      const pair = study.filter((p) => p.contentKey === key && p.tier === tier);
      const known = pair.find((p) => p.hash === hash);
      if (known) return known;
      if (!studyUrls.has(hash)) studyUrls.set(hash, dataUrl(bytes, MIME[info.format]));
      const free = number !== undefined && number > 0 && !pair.some((p) => p.number === number);
      const n = free ? number : Math.max(0, ...pair.map((p) => p.number)) + 1;
      const photo: StudyPhoto = { contentKey: key, tier, number: n, hash, ext: info.format, seen: false, addedAt: now };
      study.push(photo);
      return photo;
    },
    studyPhotos: async () =>
      [...study].sort((a, b) => (a.contentKey !== b.contentKey ? (a.contentKey < b.contentKey ? -1 : 1) : a.tier !== b.tier ? a.tier - b.tier : a.number - b.number)),
    studySeen: async (key, tier, hash, reset) => {
      study.forEach((p, i) => {
        if (p.contentKey !== key || p.tier !== tier) return;
        const seen = p.hash === hash ? true : reset ? false : p.seen;
        study[i] = { ...p, seen };
      });
    },
    studyRemove: async (key, tier, number) => {
      const i = study.findIndex((p) => p.contentKey === key && p.tier === tier && p.number === number);
      if (i >= 0) study.splice(i, 1);
    },
    studyUrl: (hash) => studyUrls.get(hash) ?? '',
    // The preview keeps the file as given (no conversion); a background's shape from its header.
    assetImport: async (kind, key, bytes, opts) => {
      if (bytes.length > USER_MAX_MB[kind] * 1024 * 1024) throw new Error(`asset refused: larger than ${USER_MAX_MB[kind]} MB`);
      let ext: string;
      let size: { width?: number; height?: number; orientation?: 'portrait' | 'landscape' } = {};
      let type: string;
      if (kind === 'bg') {
        const { info, issues } = checkImage(bytes.length, inspectImage(bytes));
        if (!info || issues.some((i) => i.level === 'error' && i.code === 'FORMAT')) throw new Error('asset refused: FORMAT');
        ext = info.format;
        type = MIME[info.format];
        size = { width: info.width, height: info.height, orientation: info.height > info.width ? 'portrait' : 'landscape' };
      } else {
        const m = sniffMedia(bytes);
        if (!m || !USER_FORMATS[kind].includes(m)) throw new Error('asset refused: FORMAT');
        ext = m;
        type = { mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav', mp4: 'video/mp4', mov: 'video/quicktime' }[m];
      }
      const hash = await sha256(bytes);
      const same = userAssets.filter((a) => a.kind === kind && a.key === key);
      const known = same.find((a) => a.hash === hash);
      if (known) return known;
      if (!assetUrls.has(hash)) assetUrls.set(hash, dataUrl(bytes, type));
      const free = opts.number !== undefined && opts.number > 0 && !same.some((a) => a.number === opts.number);
      const number = free ? opts.number! : Math.max(0, ...same.map((a) => a.number)) + 1;
      const row: UserAssetRow = {
        kind, key, number, hash, ext, bytes: bytes.length, poster: false, addedAt: opts.now, ...size,
        ...(opts.seconds !== undefined ? { seconds: opts.seconds } : {}),
      };
      userAssets.push(row);
      return row;
    },
    assetPoster: async (hash, bytes) => {
      const { info } = checkImage(bytes.length, inspectImage(bytes));
      if (!info) throw new Error('asset refused: FORMAT');
      assetUrls.set(`${hash}_poster`, dataUrl(bytes, MIME[info.format]));
      userAssets.forEach((a, i) => {
        if (a.kind === 'fx' && a.hash === hash) userAssets[i] = { ...a, poster: true };
      });
    },
    assets: async () =>
      [...userAssets].sort((a, b) => (a.kind !== b.kind ? (a.kind < b.kind ? -1 : 1) : a.key !== b.key ? (a.key < b.key ? -1 : 1) : a.number - b.number)),
    assetRemove: async (kind, key, number) => {
      const i = userAssets.findIndex((a) => a.kind === kind && a.key === key && a.number === number);
      if (i >= 0) userAssets.splice(i, 1);
    },
    assetClear: async (kind, key) => {
      for (let i = userAssets.length - 1; i >= 0; i--) if (userAssets[i]!.kind === kind && userAssets[i]!.key === key) userAssets.splice(i, 1);
    },
    assetUrl: (hash, variant) => assetUrls.get(variant === 'asset-poster' ? `${hash}_poster` : hash) ?? '',
  };
}

/** The whole picture as a crop variant at the widest display size (1200 px). */
export const WHOLE_VARIANT = cropVariant({ x: 0, y: 0, w: 1, h: 1 }, ART_WIDTHS[ART_WIDTHS.length - 1]!);

/**
 * The address of a whole picture (the stage, the album, the crop editor). On a phone it is the
 * picture made 1200 px wide once and kept (docs/11 §3.2, §7.2; T8-03), so a 2048 px or larger
 * original is never decoded on screen; the desktop shows the original.
 */
export function wholeUrl(lib: ArtLibrary, hash: string, mobile = isMobile()): string {
  return lib.url(hash, mobile && lib.servesCrops ? WHOLE_VARIANT : 'orig');
}

export const ArtContext = createContext<ArtLibrary>(memoryArtLibrary());
export const useArt = () => useContext(ArtContext);
