/** Studying together's save data (ADR-023, docs/02 §10.13, T17-03): the cap by the settings, the 16 mains, her lines' inputs. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import type { StudyData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));

describe('studyData (docs/02 §10.13)', () => {
  it('the 16 mains, her inputs, and the cap by fan service and display', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) })).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270313', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1', settings: { fanService: 2, romance: 1, display: 'FULL' } }, db);
    const get = async (character?: string) => ((await runJob({ kind: 'studyData', ...(character ? { character } : {}) }, db)) as { data: StudyData }).data;
    const all = await get();
    expect(all.characters).toHaveLength(16);
    expect(all.cap).toBe(2);
    expect(all.seed).toBe('20270313');
    expect(all.her).toBeUndefined();
    const eva = await get('eva');
    expect(eva.her).toMatchObject({ key: 'eva', personality: expect.any(String), level: expect.any(Number), dating: false });
    await db.execBatch([{ sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('fanService', '3')" }]);
    expect((await get()).cap).toBe(4);
    await db.execBatch([{ sql: "INSERT OR REPLACE INTO game_settings (key, value) VALUES ('display', 'MINIMAL')" }]);
    expect((await get()).cap).toBe(0);
  });
});
