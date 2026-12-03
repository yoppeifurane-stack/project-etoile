/**
 * Save slots as the UI sees them (docs/02 §13, T3-03): the game runs on one open database (the
 * working file), and a store saves it into a slot, loads a slot back, lists and deletes slots.
 * In the desktop app the files live in Rust (src-tauri/src/saves.rs); the browser preview keeps
 * them in memory (`browser-store.ts`).
 * @see docs/02_gdd.md §13, docs/07_tech_architecture.md §3.3
 */
import { invoke } from '@tauri-apps/api/core';
import type { SqlExecutor } from '@etoile/persistence';
import { tauriSqlExecutor } from '../ipc/tauri-sql.ts';

export const MANUAL_SLOTS = 10;
export const AUTO_SLOTS = 3;

/** `manual-1`..`manual-10`, `auto-1`..`auto-3`. */
export type SlotName = `manual-${number}` | `auto-${number}`;

export const manualSlots = (): SlotName[] =>
  Array.from({ length: MANUAL_SLOTS }, (_, i) => `manual-${i + 1}` as const);

/** A slot that holds a file (docs/06 §4.17): what its save says, or why it cannot be read. */
export interface SlotInfo {
  readonly slot: SlotName;
  readonly team?: string;
  readonly year?: number;
  readonly turnCode?: string;
  readonly updatedAt?: string;
  readonly error?: string;
}

export interface SaveStore {
  /** The open game's database (stable: it follows new games and loads). */
  readonly executor: SqlExecutor;
  /** learning.db (T5-04, docs/08 §11): shared by every save. */
  readonly learning?: SqlExecutor;
  /** Opens the working database; `fresh` empties it first (a new game). */
  openGame(fresh: boolean): Promise<void>;
  /** Writes the open game into a slot (`auto`: the autosave rotation); returns the slot used. */
  save(slot: SlotName | 'auto'): Promise<SlotName>;
  /** Makes a slot the open game. */
  load(slot: SlotName): Promise<void>;
  /** The slots that hold a file, manual first. */
  list(): Promise<SlotInfo[]>;
  remove(slot: SlotName): Promise<void>;
}

/** The desktop app's store (Rust commands `game_open`, `save_*`). */
export function tauriSaveStore(): SaveStore {
  return {
    executor: tauriSqlExecutor(),
    learning: tauriSqlExecutor('learning'),
    openGame: (fresh) => invoke('game_open', { fresh }),
    save: (slot) => invoke<SlotName>('save_write', { slot }),
    load: (slot) => invoke('save_load', { slot }),
    list: async () => {
      const rows = await invoke<
        {
          slot: SlotName;
          team: string | null;
          year: number | null;
          turnCode: string | null;
          updatedAt: string | null;
          error: string | null;
        }[]
      >('save_list');
      return rows.map((r) => ({
        slot: r.slot,
        ...(r.team !== null ? { team: r.team } : {}),
        ...(r.year !== null ? { year: r.year } : {}),
        ...(r.turnCode !== null ? { turnCode: r.turnCode } : {}),
        ...(r.updatedAt !== null ? { updatedAt: r.updatedAt } : {}),
        ...(r.error !== null ? { error: r.error } : {}),
      }));
    },
    remove: (slot) => invoke('save_delete', { slot }),
  };
}
