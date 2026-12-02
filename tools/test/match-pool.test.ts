/**
 * The match pool (T2-17): the same results as playing the matches one by one.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { loadContent } from '../../packages/content/src/index.ts';
import { seasonSteps } from '../../packages/core/src/index.ts';
import { simulateMatch, type MatchSetup } from '../../packages/engine/src/index.ts';
import { readContentDir } from '../lib/content-files.ts';
import { createMatchPool } from '../lib/match-pool.ts';

const root = new URL('../../', import.meta.url).pathname;
const dir = join(root, 'content');
const c = loadContent(readContentDir(dir));

describe('match pool (T2-17)', () => {
  it('plays a week of the league exactly as one by one, in order', async () => {
    const week = (seasonSteps({ content: c, seed: 3n }).next().value as MatchSetup[]).slice(0, 6);
    const pool = createMatchPool(dir, c, 3);
    try {
      const pooled = await pool.simulateMany(week);
      assert.deepEqual(
        pooled.map((r) => [r.checksum, r.finalScore]),
        week.map((s) => {
          const r = simulateMatch(s);
          return [r.checksum, r.finalScore];
        }),
      );
    } finally {
      await pool.close();
    }
  });

  it('refuses setups from other content', async () => {
    const week = seasonSteps({ content: c, seed: 3n }).next().value as MatchSetup[];
    const pool = createMatchPool(dir, c, 1);
    try {
      await assert.rejects(
        pool.simulateMany([{ ...week[0]!, balance: structuredClone(c.balance) }]),
        /its own content/,
      );
    } finally {
      await pool.close();
    }
  });
});
