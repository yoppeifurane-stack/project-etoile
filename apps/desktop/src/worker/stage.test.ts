/** The stage's data (T6-05, docs/06 §4.0): the scene, who stands on it, the notices. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LOCATIONS } from '@etoile/core';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import type { StageData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

describe('the stage (T6-05)', () => {
  it('a scene each slot, a main character of the roster on it, not the same one every slot', { timeout: 120_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const stage = async () => ((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data;
    const mains = (await db.query("SELECT content_key FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id WHERE t.is_user = 1")).map((r) => String(r['content_key']));
    expect(mains.length).toBeGreaterThan(0);
    const who: string[] = [];
    for (let i = 0; i < 16; i++) {
      const s = await stage();
      expect(LOCATIONS).toContain(s.scene.location);
      expect(s.scene.key).toBe(`${s.scene.location}.${s.scene.time}.${s.scene.weather}`);
      expect(s.cash).toBeGreaterThan(0);
      expect(s.character).toBeDefined();
      expect(mains).toContain(s.character!.id);
      who.push(s.character!.id);
      // The same slot shows the same scene and the same character.
      expect((await stage()).character!.id).toBe(s.character!.id);
      await runJob({ kind: 'advanceDay' }, db);
    }
    expect(new Set(who).size).toBeGreaterThan(1);
  });
});
