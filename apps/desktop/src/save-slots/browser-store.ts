/**
 * The browser preview's store (T3-03): SQLite compiled to WebAssembly (sql.js), the working
 * database and the slots in memory (a reload forgets them). It lets the screens run with real
 * data in a plain browser (`vite`) and in tests; the desktop app uses the Rust store.
 * @see docs/07_tech_architecture.md §3.3
 */
import type { Database, SqlJsStatic } from 'sql.js';
import {
  saveSummary,
  type SqlExecutor,
  type SqlRow,
  type SqlStatement,
  type SqlValue,
} from '@etoile/persistence';
import { AUTO_SLOTS, MANUAL_SLOTS, type SaveStore, type SlotInfo, type SlotName } from './store.ts';

/** A SqlExecutor over one sql.js database. */
export function sqlJsExecutor(db: () => Database): SqlExecutor {
  return {
    query: async (sql: string, params: readonly SqlValue[] = []) => {
      const st = db().prepare(sql);
      try {
        st.bind([...params]);
        const rows: SqlRow[] = [];
        // The column names once, not on every row as getAsObject does (T7-02).
        let names: string[] | undefined;
        while (st.step()) {
          names ??= st.getColumnNames();
          const v = st.get();
          const row: Record<string, SqlValue> = {};
          for (let i = 0; i < names.length; i++) row[names[i]!] = v[i] as SqlValue;
          rows.push(row);
        }
        return rows;
      } finally {
        st.free();
      }
    },
    execBatch: async (statements: readonly SqlStatement[]) => {
      const d = db();
      d.run('BEGIN');
      try {
        for (const s of statements) d.run(s.sql, [...(s.params ?? [])]);
        d.run('COMMIT');
      } catch (e) {
        d.run('ROLLBACK');
        throw e;
      }
    },
  };
}

const isSlot = (s: string): s is SlotName => {
  const m = /^(manual|auto)-([1-9]\d*)$/.exec(s);
  return !!m && Number(m[2]) <= (m[1] === 'manual' ? MANUAL_SLOTS : AUTO_SLOTS);
};

export function browserSaveStore(SQL: SqlJsStatic): SaveStore {
  let current: Database = new SQL.Database();
  // learning.db of the browser preview: in memory (a reload forgets it).
  const learning: Database = new SQL.Database();
  const slots = new Map<SlotName, { bytes: Uint8Array; at: number }>();
  let clock = 0;
  const check = (slot: string): SlotName => {
    if (!isSlot(slot)) throw new Error(`not a save slot: ${slot}`);
    return slot;
  };
  const read = async (slot: SlotName, bytes: Uint8Array): Promise<SlotInfo> => {
    const db = new SQL.Database(bytes);
    try {
      const s = await saveSummary(sqlJsExecutor(() => db));
      if (!s) return { slot, error: 'no game in the file' };
      return { slot, team: s.team, year: s.year, turnCode: s.turnCode, updatedAt: s.updatedAt };
    } catch (e) {
      return { slot, error: e instanceof Error ? e.message : String(e) };
    } finally {
      db.close();
    }
  };
  return {
    executor: sqlJsExecutor(() => current),
    learning: sqlJsExecutor(() => learning),
    openGame: async (fresh) => {
      if (fresh) {
        current.close();
        current = new SQL.Database();
      }
    },
    save: async (slot) => {
      let name: SlotName;
      if (slot === 'auto') {
        const autos = Array.from({ length: AUTO_SLOTS }, (_, i) => `auto-${i + 1}` as const);
        name =
          autos.find((s) => !slots.has(s)) ??
          autos.reduce((a, b) => (slots.get(a)!.at <= slots.get(b)!.at ? a : b));
      } else name = check(slot);
      slots.set(name, { bytes: current.export(), at: ++clock });
      return name;
    },
    load: async (slot) => {
      const s = slots.get(check(slot));
      if (!s) throw new Error(`the slot ${slot} is empty`);
      current.close();
      current = new SQL.Database(s.bytes);
    },
    list: async () => {
      const order = [
        ...Array.from({ length: MANUAL_SLOTS }, (_, i) => `manual-${i + 1}` as const),
        ...Array.from({ length: AUTO_SLOTS }, (_, i) => `auto-${i + 1}` as const),
      ];
      const out: SlotInfo[] = [];
      for (const s of order) {
        const v = slots.get(s);
        if (v) out.push(await read(s, v.bytes));
      }
      return out;
    },
    remove: async (slot) => {
      slots.delete(check(slot));
    },
  };
}

/** Loads sql.js with its WebAssembly from the app's own files (no network). */
export async function loadBrowserStore(): Promise<SaveStore> {
  const [{ default: init }, { default: wasmUrl }] = await Promise.all([
    import('sql.js'),
    import('sql.js/dist/sql-wasm.wasm?url'),
  ]);
  return browserSaveStore(await init({ locateFile: () => wasmUrl }));
}
