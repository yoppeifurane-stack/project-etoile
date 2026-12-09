/**
 * The learning calendar through the learning API (T23-01, ADR-026): the cards come due on the
 * learning calendar (the save's days), a card relearned in minutes comes back the same day, and the
 * dues of before the switch carry on.
 * @see docs/02_gdd.md §10.14
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { migrate } from '@etoile/persistence';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { learningApi } from './api.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));

async function setup() {
  const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
  let real = new Date(2027, 0, 5, 9, 0).getTime();
  const clock = () => new Date(real);
  const game = store.executor;
  await migrate(game);
  await game.query('PRAGMA foreign_keys = OFF');
  await game.execBatch([{ sql: `INSERT INTO calendar_state (id, date, slot) VALUES (1, '2027-02-19', 'DAY')` }]);
  const api = learningApi(store.learning!, clock, game);
  await api.saveSettings({ ...(await api.settings()), modes: ['RECOG'] });
  const moveGame = (date: string) => game.execBatch([{ sql: 'UPDATE calendar_state SET date = ? WHERE id = 1', params: [date] }]);
  return { api, store, moveGame, pass: (ms: number) => (real += ms) };
}

describe('the learning calendar in the learning API (T23-01)', () => {
  it("the learning's today starts on the device date and follows the save's days, not the device's", async () => {
    const { api, moveGame, pass } = await setup();
    expect((await api.moment()).day).toBe('2027-01-05');
    await moveGame('2027-02-22');
    expect((await api.moment()).day).toBe('2027-01-08');
    pass(5 * 86_400_000); // the device's days do nothing
    expect((await api.moment()).day).toBe('2027-01-08');
  });

  it('a card answered wrong comes back the same day after the minutes pass', async () => {
    const { api, pass } = await setup();
    const t = await api.today(false);
    const card = t.fresh[0]!;
    await api.answer(card.cardId, 'WRONG', 2000);
    expect((await api.today(false)).due.some((c) => c.cardId === card.cardId)).toBe(false);
    pass(30 * 60_000);
    const later = await api.today(false);
    expect(later.due.some((c) => c.cardId === card.cardId)).toBe(true);
    expect((await api.moment()).day).toBe('2027-01-05');
  });

  it('a card learned comes due when the save moves on, and the time stops at 23:59', async () => {
    const { api, moveGame, pass } = await setup();
    const card = (await api.today(false)).fresh[0]!;
    await api.answer(card.cardId, 'CORRECT', 2000);
    pass(15 * 60_000);
    await api.answer(card.cardId, 'CORRECT', 2000);
    expect((await api.today(false)).due.some((c) => c.cardId === card.cardId)).toBe(false);
    await moveGame('2027-05-30');
    expect((await api.today(false)).due.some((c) => c.cardId === card.cardId)).toBe(true);
    pass(40 * 3_600_000);
    const m = await api.moment();
    expect(m.day).toBe('2027-04-15'); // 100 days on
    expect(new Date(m.now).getHours()).toBe(23);
  });

  it('a due set before the switch carries on (it is not converted)', async () => {
    const { api, store } = await setup();
    const card = (await api.today(false)).fresh[0]!;
    // A card of before the switch, due yesterday on the device's date.
    await store.learning!.execBatch([{ sql: 'UPDATE vocab_cards SET due = ?, state = 2, reps = 3, stability = 5, last_review = ? WHERE card_id = ?', params: [new Date(2027, 0, 4, 9).toISOString(), new Date(2026, 11, 30).toISOString(), card.cardId] }]);
    expect((await api.today(false)).due.some((c) => c.cardId === card.cardId)).toBe(true);
  });
});
