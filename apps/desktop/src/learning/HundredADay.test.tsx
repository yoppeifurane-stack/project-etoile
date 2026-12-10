/**
 * T23-09 (ADR-028): a study day is 100 questions at most — 「今日の分を全部」 and the home's preview
 * stay within it, the settings say what more forms do, and the forms' switch is told once.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { learningApi } from './api.ts';
import { Vocabulary, formsNoticeLine, type Voice } from './Vocabulary.tsx';
import { studyDayPreview } from './studyDay.ts';
import { learningNumbers } from './setup.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const clock = () => new Date('2027-01-05T09:00:00.000Z');
const voice: Voice = { available: async () => false, speak: async () => undefined };
beforeEach(() => localStorage.clear());
afterEach(cleanup);

async function open() {
  const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
  const api = learningApi(store.learning!, clock);
  const { day } = await api.moment();
  return { api, db: store.learning!, day };
}

describe('a day of 100 questions (T23-09)', () => {
  it('「今日の分を全部」 and the home preview stay within 100 however many are due', async () => {
    const { api, db, day } = await open();
    await api.today(false);
    // 180 words met long ago, all due today, and 50 new words waiting.
    const met = await db.query(`SELECT card_id FROM vocab_cards WHERE mode = 'RECOG' ORDER BY card_id LIMIT 180`);
    await db.execBatch([
      ...met.map((r, i) => ({
        sql: `UPDATE vocab_cards SET state = 2, due = ?, stability = 10, difficulty = 5, reps = 3, scheduled_days = 10, last_review = '2026-12-20T09:00:00.000Z' WHERE card_id = ?`,
        params: [new Date(Date.parse('2027-01-04T00:00:00.000Z') - i * 60_000).toISOString(), Number(r['card_id'])],
      })),
      { sql: 'UPDATE learning_profile SET word_bank = 50, word_bank_date = ? WHERE id = 1', params: [day] },
    ]);
    const view = await api.today(false);
    const all = view.courses.find((c) => c.all)!;
    expect(learningNumbers.pace.perDayMax).toBe(100);
    expect(all.cards).toBe(100);
    expect(view.due.length + view.fresh.length).toBe(100);
    expect(view.fresh.filter((c) => c.mode === 'RECOG').length).toBeGreaterThanOrEqual(1);
    const p = studyDayPreview(view);
    expect(p.cards).toBe(100);
    expect(p.newWords + p.reviews).toBeLessThanOrEqual(100);
  });

  it('the settings say that more forms put reviews off to the next day', async () => {
    const { api } = await open();
    render(<Vocabulary api={api} voice={voice} />);
    fireEvent.click(await screen.findByRole('tab', { name: '設定' }));
    expect(await screen.findByText('形式を増やすと1日100問に収まらず、復習が次の日に回ります。')).toBeTruthy();
  });

  it('the forms switched are told once on the learning screen', async () => {
    const { api, db } = await open();
    await api.today(false);
    await db.execBatch([{ sql: `UPDATE learning_profile SET forms_notice = '["RECOG","LISTEN"]' WHERE id = 1` }]);
    const line = '1日100問に合わせて、出題する形式を「意味を選ぶ」と「聞いて意味を選ぶ」にしました（設定で変えられます）';
    expect(formsNoticeLine(['RECOG', 'LISTEN'])).toBe(line);
    expect(formsNoticeLine(['RECOG'])).toBe('1日100問に合わせて、出題する形式を「意味を選ぶ」だけにしました（設定で変えられます）');
    const first = render(<Vocabulary api={api} voice={voice} />);
    expect((await screen.findByText(line, {}, { timeout: 5000 })).getAttribute('role')).toBe('status');
    first.unmount();
    expect(await api.formsNotice()).toBeNull();
    render(<Vocabulary api={api} voice={voice} />);
    await screen.findByRole('button', { name: 'ほかの学び方' }, { timeout: 5000 });
    expect(screen.queryByText(line)).toBeNull();
  });
});
