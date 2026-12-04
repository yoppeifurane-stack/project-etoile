/** Outfits (T6-15, docs/02 §11.3): unlocked by level, dressed, bought with étoiles, given by events. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import { eventCostumes } from './costumes.ts';
import type { WardrobeData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

describe('outfits (T6-15)', () => {
  it('Lv4 unlocks the casual and the favourite with popularity; she wears one she has; étoiles buy one once', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270304', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const [p] = await db.query(
      `SELECT p.player_id, p.popularity FROM players p JOIN teams t ON t.team_id = p.team_id AND t.is_user = 1 WHERE p.status = 'ACTIVE' ORDER BY p.player_id LIMIT 1`,
    );
    const id = Number(p!['player_id']);
    const player = `P${id}`;
    const pop = Number(p!['popularity']);
    await db.execBatch([{ sql: 'INSERT OR REPLACE INTO relationships (player_id, points, level) VALUES (?, 120, 4)', params: [id] }]);
    await runJob({ kind: 'advanceDay' }, db);
    let w = ((await runJob({ kind: 'wardrobe', player }, db)) as { data: WardrobeData }).data;
    const has = (x: string) => w.outfits.find((o) => o.id === x)?.unlocked;
    expect(has('PRACTICE')).toBe(true);
    expect(has('CASUAL')).toBe(true);
    expect(has('FREE_1')).toBe(true);
    expect(has('FREE_2')).toBe(false);
    const [after] = await db.query('SELECT popularity FROM players WHERE player_id = ?', [id]);
    expect(Number(after!['popularity'])).toBe(Math.min(100, pop + 4));
    // Once each: another day adds nothing.
    await runJob({ kind: 'advanceDay' }, db);
    expect(Number((await db.query('SELECT COUNT(*) AS n FROM player_costumes WHERE player_id = ?', [id]))[0]!['n'])).toBe(2);
    w = ((await runJob({ kind: 'setDress', player, outfit: 'FREE_1' }, db)) as { data: WardrobeData }).data;
    expect(w.dress).toBe('FREE_1');
    await expect(runJob({ kind: 'setDress', player, outfit: 'FREE_2' }, db)).rejects.toThrow();
    const wrong = ((await runJob({ kind: 'buyCostume', ref: 'r1', player, outfit: 'FREE_2', amount: 1 }, db)) as { data: { ok: boolean } }).data;
    expect(wrong.ok).toBe(false);
    const ok = ((await runJob({ kind: 'buyCostume', ref: 'r2', player, outfit: 'FREE_2', amount: 60 }, db)) as { data: { ok: boolean } }).data;
    expect(ok.ok).toBe(true);
    const again = ((await runJob({ kind: 'buyCostume', ref: 'r3', player, outfit: 'FREE_2', amount: 60 }, db)) as { data: { ok: boolean; reason?: string } }).data;
    expect(again.reason).toBe('OWNED');
    const [sp] = await db.query("SELECT point_type, action FROM learning_spends WHERE ref = 'r2'");
    expect(sp).toEqual({ point_type: 'ETOILE', action: 'COSTUME' });
    await db.execBatch(eventCostumes([`${player}:EVENT_2`], '2027-03-02'));
    w = ((await runJob({ kind: 'wardrobe', player }, db)) as { data: WardrobeData }).data;
    expect(has('EVENT_2')).toBe(true);
  });
});
