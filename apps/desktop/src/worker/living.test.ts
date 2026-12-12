/** Living together (ADR-029, docs/02 §11.5): the invitation's choices write story_flags `living`, or nothing. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import type { ActionData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

describe('living together (ADR-029)', () => {
  it('accepting the key keeps the day as living; not yet writes nothing and costs no affinity', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const [eva] = await db.query("SELECT player_id FROM characters WHERE content_key = 'eva'");
    const id = Number(eva!['player_id']);
    const scope = `P${id}`;
    const [cal] = await db.query("SELECT value FROM game_settings WHERE key = 'currentDate'");
    await db.execBatch([
      { sql: 'DELETE FROM pending_event', params: [] },
      { sql: 'INSERT OR REPLACE INTO relationships (player_id, points, level) VALUES (?, 999, 5)', params: [id] },
      { sql: "INSERT INTO story_flags (scope, flag, value) VALUES (?, 'dating', 20270301)", params: [scope] },
    ]);
    const invite = async (choice: string) => {
      await db.execBatch([
        { sql: "INSERT INTO pending_event (id, event_id, trigger, cast_json, date, slot) VALUES (1, 'eva_living_01', 'AUTO', ?, ?, 'NIGHT')", params: [JSON.stringify({ A: scope }), String(cal?.['value'] ?? '2027-03-01')] },
      ]);
      return ((await runJob({ kind: 'chooseEvent', choice }, db)) as { data: ActionData }).data;
    };
    const living = async () => db.query("SELECT value FROM story_flags WHERE flag = 'living'");
    const no = await invite('not_yet');
    expect(no.outcome?.lines.some((l) => l.kind === 'LIVING')).toBe(false);
    expect(no.outcome?.lines.filter((l) => l.kind === 'AFFINITY').every((l) => l.points >= 0)).toBe(true);
    expect(await living()).toEqual([]);
    const yes = await invite('accept');
    expect(yes.outcome?.lines.some((l) => l.kind === 'LIVING')).toBe(true);
    const rows = await db.query("SELECT scope, value FROM story_flags WHERE flag = 'living'");
    expect(rows).toHaveLength(1);
    expect(rows[0]!['scope']).toBe(scope);
    expect(String(rows[0]!['value'])).toMatch(/^20\d{6}$/);
  });
});
