/**
 * Moving data between the Mac, Windows and the iPhone (T8-02, ADR-012), as the screen sees it.
 * Rust keeps the transfer folder (`<user data>/transfer/`, `src-tauri/src/transfer.rs`): exports
 * are written there, and a file picked in the app is copied there before it is read, so a large
 * zip never has to sit in the WebView. The browser preview has no transfer folder.
 * @see docs/adr/ADR-012-ios.md, docs/ios.md
 */
import { invoke } from '@tauri-apps/api/core';

export type TransferKind = 'art' | 'save' | 'learning' | 'other';

export interface TransferFile {
  readonly name: string;
  readonly kind: TransferKind;
  readonly bytes: number;
  readonly modifiedMs?: number | null;
}

export interface ArtImportReport {
  readonly added: number;
  readonly known: number;
  readonly presets: number;
  readonly templates: number;
  /** Collab pictures new to this library (T12-10; absent from an older app). */
  readonly collab?: number;
  /** Scene photos new to this library (T13-03; absent from an older app). */
  readonly scenes?: number;
  /** Study photos (tiers 1–4) added (T17-01). */
  readonly study?: number;
  /** Training photos added (T24-01; absent from an older app). */
  readonly training?: number;
  /** Clear images added (T24-01; absent from an older app). */
  readonly clear?: number;
  /** Imported assets new to this library (AS-13). */
  readonly assets?: number;
  readonly skipped: readonly string[];
}

export interface TransferApi {
  /** The folder's path and its files, newest first. */
  info(): Promise<{ dir: string; files: TransferFile[] }>;
  /** Writes every picture (zip), a save slot or learning.db into the folder. */
  exportArt(stamp: string, now: string): Promise<{ file: TransferFile; missing: number }>;
  exportSave(slot: string, stamp: string): Promise<{ file: TransferFile }>;
  exportLearning(stamp: string): Promise<{ file: TransferFile }>;
  /** Copies a picked file into the folder (under a free name). */
  receive(name: string, bytes: Uint8Array): Promise<TransferFile>;
  importArt(name: string, now: string): Promise<ArtImportReport>;
  /** Into a manual slot; the slot's previous file is kept as `.bak`. */
  importSave(name: string, slot: string): Promise<void>;
  /** Replaces learning.db; the previous one is kept as `learning.db.bak`. */
  importLearning(name: string): Promise<void>;
  /** A file's bytes (for the share sheet; up to 100 MB). */
  read(name: string): Promise<Uint8Array>;
  remove(name: string): Promise<void>;
}

/** The most a file read back for the share sheet may be (as Rust's `MAX_SHARE_BYTES`). */
export const MAX_SHARE_BYTES = 100 * 1024 * 1024;
/** The most a picked file may be: larger ones go through the folder (Files, Finder, Explorer). */
export const MAX_PICK_BYTES = 300 * 1024 * 1024;

/** `20261205-153000` from a local time (file names). */
export function stampOf(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** The desktop and iPhone app's transfer (Rust commands `transfer_*`). */
export function tauriTransfer(): TransferApi {
  const imp = (kind: string, name: string, extra: Record<string, unknown> = {}) =>
    invoke<{ art: ArtImportReport | null }>('transfer_import', { kind, name, slot: null, now: '', ...extra });
  return {
    info: () => invoke('transfer_info'),
    exportArt: (stamp, now) => invoke('transfer_export', { kind: 'art', slot: null, stamp, now }),
    exportSave: (slot, stamp) => invoke('transfer_export', { kind: 'save', slot, stamp, now: '' }),
    exportLearning: (stamp) => invoke('transfer_export', { kind: 'learning', slot: null, stamp, now: '' }),
    receive: (name, bytes) =>
      invoke('transfer_receive', bytes, { headers: { 'x-name': encodeURIComponent(name) } }),
    importArt: async (name, now) => (await imp('art', name, { now })).art!,
    importSave: async (name, slot) => void (await imp('save', name, { slot })),
    importLearning: async (name) => void (await imp('learning', name)),
    read: async (name) => new Uint8Array(await invoke<ArrayBuffer>('transfer_read', { name })),
    remove: (name) => invoke('transfer_delete', { name }),
  };
}
