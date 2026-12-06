/** The home's team on the stage (ADR-016, T12-03, docs/06 §4.0). */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import type { StageData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

describe('the home team (T12-03)', () => {
  it('the stage carries five ranks, the squad fatigue and the morale face', { timeout: 120_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const s = ((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data;
    const team = s.team!;
    expect(team.ranks.map((r) => r.key)).toEqual(['OFF', 'DEF', 'KICK', 'DEPTH', 'TACTICS']);
    for (const r of team.ranks) {
      expect(r.value).toBeGreaterThanOrEqual(1);
      expect(r.value).toBeLessThanOrEqual(99);
      expect(r.rank).toMatch(/^[SA-G]$/);
    }
    expect(team.fatigue).toBeGreaterThanOrEqual(0);
    expect([1, 2, 3, 4, 5]).toContain(team.face);
    // No game in the opening turn of the year.
    expect(team.daysToGame).toBeUndefined();
  });
});
