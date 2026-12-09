/** The rival's ace (T22-03, docs/02 §17.8): found on her club, on 「今日の鍵」, and in the cut-ins. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import type { PlayRecord } from '@etoile/engine';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { content } from './content.ts';
import { runJob } from './jobs.ts';
import { gameStars } from './match.ts';
import { rivalAceOf, rivalIdsOf } from './rival.ts';
import type { JobResult, WorkerJob } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

describe('the rival ace (T22-03)', () => {
  it('each rival on her club; 「今日の鍵」 shows the opponent’s ace when it has one', { timeout: 120_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'VETERAN', now: '2027-03-01T10:00:00Z' }, db);
    const run = <K extends WorkerJob['kind']>(job: Extract<WorkerJob, { kind: K }>) => runJob(job, db) as Promise<Extract<JobResult, { kind: K }>>;
    const rivals = await rivalIdsOf(db);
    const keys = new Set(content().characters.filter((c) => c.role === 'RIVAL').map((c) => c.id));
    expect(rivals.size).toBe(keys.size);
    expect([...rivals.values()].every((k) => keys.has(k))).toBe(true);
    // Her own club gives her as the ace, with her face and her club.
    const [row] = await db.query(`SELECT t.abbr FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id WHERE c.content_key = ?`, [[...rivals.values()][0]!]);
    const ace = await rivalAceOf(db, String(row!['abbr']));
    expect(ace?.id).toBe([...rivals.values()][0]);
    expect(ace?.club.abbr).toBe(String(row!['abbr']));
    expect(ace?.portrait.seed).toBeTypeOf('number');
    const k = (await run({ kind: 'matchKeys' })).data;
    expect(k.rival?.id).toBe((await rivalAceOf(db, k.opponent.abbr))?.id);
  });
  it('a big play: a main character first, else the opponent’s ace; none on a small play', () => {
    const rec = (yards: number, carrier: string, target?: string) =>
      ({ kind: 'PASS', result: { type: 'COMPLETE', yards }, players: { carrier, target, tacklers: [] } }) as unknown as PlayRecord;
    const stars = gameStars([rec(45, 'P2', 'P1'), rec(45, 'P2'), rec(3, 'P2')], new Set(['P1']), new Set(['P2']));
    expect(stars).toEqual(['P1', 'P2', undefined]);
  });
});
