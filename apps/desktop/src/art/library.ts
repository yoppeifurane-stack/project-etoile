/**
 * The art library as the screens see it (docs/11 §7; T3-12). In the desktop app the pictures are
 * files that Rust keeps (`src-tauri/src/art.rs`) and serves as `etoile-art://<hash>/<variant>`;
 * the screens never see a path. The browser preview keeps them in memory (a reload forgets them)
 * and crops on screen.
 * @see docs/11_art_pipeline.md §7
 */
import { createContext, useContext } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { checkImage, inspectImage, type ArtFormat } from '@etoile/core';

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
  };
}

export const ArtContext = createContext<ArtLibrary>(memoryArtLibrary());
export const useArt = () => useContext(ArtContext);
