/** T23-03: a study day — the result's 「今日はここまで」, closing the screen, and the home's preview. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { learningApi } from './api.ts';
import { Vocabulary, type Voice } from './Vocabulary.tsx';
import { studyDayPreview, studyDayWords } from './studyDay.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const clock = () => new Date('2027-01-05T09:00:00.000Z');
const voice: Voice = { available: async () => false, speak: async () => undefined };
beforeEach(() => localStorage.clear());
afterEach(cleanup);

async function open(can: boolean) {
  const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
  const api = learningApi(store.learning!, clock);
  const { day } = await api.moment();
  await store.learning!.execBatch([{ sql: 'UPDATE learning_profile SET word_bank = 15, word_bank_date = ? WHERE id = 1', params: [day] }]);
  const ends: boolean[] = [];
  const view = render(<Vocabulary api={api} voice={voice} time="day" day={{ can, end: (home) => void ends.push(home) }} />);
  await screen.findByRole('button', { name: 'ほかの学び方' }, { timeout: 5000 });
  return { api, ends, view };
}
const choices = () => screen.getAllByRole('button').filter((b) => b.querySelector('.learn-key'));
const rightIndex = () => choices().findIndex((b) => b.textContent?.endsWith('～である'));

async function answerOneAndStop() {
  fireEvent.click(screen.getAllByRole('button', { name: /分のコース/ })[0]!);
  await screen.findByText('être');
  fireEvent.click(choices()[rightIndex()]!);
  await screen.findByText('+3ポイント');
  fireEvent.keyDown(window, { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: '終える' }));
  await screen.findByRole('region', { name: '今日の学習の終わり' });
}

describe('a study day (T23-03)', () => {
  it('a card of today answered: the primary 「今日はここまで」 ends the day and goes home; 「もう少し続ける」 beside it', async () => {
    const { ends } = await open(true);
    await answerOneAndStop();
    const end = screen.getByRole('button', { name: '今日はここまで' });
    expect(end.className).toContain('primary');
    expect(document.querySelectorAll('.learn-end-actions .primary')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'もう少し続ける' })).toBeTruthy();
    fireEvent.click(end);
    expect(ends).toEqual([true]);
  });

  it('closing the screen after a card of today ends the day once (no going home)', async () => {
    const { ends, view } = await open(true);
    await answerOneAndStop();
    view.unmount();
    expect(ends).toEqual([false]);
  });

  it('nothing graded: closing does not end the day', async () => {
    const { ends, view } = await open(true);
    view.unmount();
    expect(ends).toEqual([]);
  });

  it('out of an action slot: one line, the usual buttons, and closing moves nothing', async () => {
    const { ends, view } = await open(false);
    await answerOneAndStop();
    expect(screen.getByText('いまは時間が進まないので、勉強しても日付はそのままです。')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '今日はここまで' })).toBeNull();
    expect(screen.getByRole('button', { name: 'もう5分' })).toBeTruthy();
    view.unmount();
    expect(ends).toEqual([]);
  });

  it("the home's preview is the all course's own numbers", async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const api = learningApi(store.learning!, clock);
    const { day } = await api.moment();
    await store.learning!.execBatch([{ sql: 'UPDATE learning_profile SET word_bank = 15, word_bank_date = ? WHERE id = 1', params: [day] }]);
    const view = await api.today(false);
    const all = view.courses.find((c) => c.all)!;
    const p = studyDayPreview(view);
    expect(p).toEqual({ cards: all.cards, newWords: 15, reviews: 0, points: all.points });
    expect(studyDayWords(p)).toBe(`1日 · 新しい語 15 · 復習 0 · ＋約${all.points}`);
  });
});
