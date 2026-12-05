/** T4-14: the week's games through a pool give the same results as one by one; a broken pool falls back. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it } from 'vitest';
import { simulateMatch } from '@etoile/engine';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import { setMatchSimulator, setupOf } from './match.ts';
import { matchPool, type MatchPoolRequest } from './matchPool.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

/** A worker in this thread that answers like match.worker.ts (after a structured clone). */
function fakeWorker(fail = false) {
  const on: Record<string, ((e: never) => void)[]> = { message: [], error: [], messageerror: [] };
  return {
    postMessage(m: MatchPoolRequest) {
      const copy = structuredClone(m);
      setTimeout(() => {
        if (fail) return on['error']!.forEach((f) => f(new Event('error') as never));
        const s = setupOf('0', copy.home, copy.away);
        const result = structuredClone(simulateMatch({ ...s, seed: copy.seed, options: copy.options }));
        on['message']!.forEach((f) => f({ data: { id: copy.id, result } } as never));
      }, 0);
    },
    addEventListener(type: string, f: (e: never) => void) {
      on[type]!.push(f);
    },
    terminate() {},
  };
}

async function firstWeek() {
  const db = browserSaveStore(await sqlJs).executor;
  await runJob({ kind: 'newGame', masterSeed: '424242', difficulty: 'VETERAN', now: '2027-03-01T10:00:00Z' }, db);
  for (let i = 0; i < 3; i++) await runJob({ kind: 'advanceTurn' }, db);
  await runJob({ kind: 'advanceTurn', auto: true }, db);
  return db.query(
    `SELECT m.match_id, m.home_score, m.away_score, (SELECT COUNT(*) FROM match_player_stats s WHERE s.match_id = m.match_id) AS lines
       FROM matches m WHERE m.status = 'FINAL' ORDER BY m.match_id`,
  );
}

afterEach(() => setMatchSimulator(undefined));

describe('the match pool (T4-14)', () => {
  it('plays a week the same as in place, and falls back when a worker fails', async () => {
    const inPlace = await firstWeek();
    expect(inPlace.length).toBe(16);
    setMatchSimulator(matchPool(() => fakeWorker(), 3));
    expect(await firstWeek()).toEqual(inPlace);
    setMatchSimulator(matchPool(() => fakeWorker(true), 2));
    expect(await firstWeek()).toEqual(inPlace);
  }, 120_000);
});
