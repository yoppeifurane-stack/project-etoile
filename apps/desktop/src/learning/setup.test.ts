/** learning.db on start (T5-04): the browser store's learning database gets the built-in deck. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { enabledItems, todaysCards } from '@etoile/persistence';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { learningNumbers, prepareLearning } from './setup.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));

describe('learning.db setup (T5-04)', () => {
  it('migrates and installs Core A1 once; the day has 15 new cards', async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const db = store.learning!;
    await prepareLearning(db, '2027-01-05T09:00:00.000Z');
    await prepareLearning(db, '2027-01-05T09:00:00.000Z');
    expect((await enabledItems(db)).length).toBe(500);
    const q = await todaysCards(db, '2027-01-05T09:00:00.000Z', '2027-01-05', learningNumbers);
    expect(q.fresh.length).toBe(15);
  });
});
