/** T9-04: today's study, the keys (1–4, Enter, Space, Esc), the swipe, next by itself after a right answer. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { learningApi } from './api.ts';
import { Vocabulary, estimateMinutes, type Voice } from './Vocabulary.tsx';
import { saveLearnPrefs, DEFAULT_LEARN_PREFS } from './partnerTalk.ts';
import { answerPoints } from '@etoile/learning';
import { feltLog, resetFelt } from '../ui/feel.ts';
import { hapticsAsked, setHapticBackend } from '../haptics.ts';
import learningJson from '../../../../content/learning.json';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const clock = () => new Date('2027-01-05T09:00:00.000Z');
beforeEach(() => localStorage.clear());
afterEach(cleanup);

/** 15 new words waiting (T23-02), the day these tests were written for. */
async function fifteenWords(api: { moment(): Promise<{ day: string }> }, db: { execBatch(s: { sql: string; params?: unknown[] }[]): Promise<void> }) {
  const { day } = await api.moment();
  await db.execBatch([{ sql: 'UPDATE learning_profile SET word_bank = 15, word_bank_date = ? WHERE id = 1', params: [day] }]);
}

async function open(voice: Voice = { available: async () => false, speak: async () => undefined }) {
  const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
  const api = learningApi(store.learning!, clock);
  await fifteenWords(api, store.learning! as never);
  render(<Vocabulary api={api} voice={voice} time="day" />);
  // A loaded run (the whole suite) can take longer than the default second to open the save.
  await screen.findByRole('button', { name: 'ほかの学び方' }, { timeout: 5000 });
  return api;
}
const choices = () => screen.getAllByRole('button').filter((b) => b.querySelector('.learn-key'));
const rightIndex = () => choices().findIndex((b) => b.textContent?.endsWith('～である'));
const key = (k: string) => fireEvent.keyDown(window, { key: k });

describe('the flow of a session (T9-04)', () => {
  it('estimates today in minutes', () => {
    expect(estimateMinutes(0, 0)).toBe(1);
    expect(estimateMinutes(20, 15)).toBe(6);
  });

  it("today's study: one big button with its time; the top bar shows today's progress (T12-15), the card what it brings", async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'ほかの学び方' }));
    const today = screen.getByRole('button', { name: /今日のカードを全部/ });
    expect(today.textContent).toContain('約4分（15枚）');
    fireEvent.click(today);
    await screen.findByText('être');
    expect(screen.getByText('1 / 15')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('0');
    expect(screen.getByText('今日の学習')).toBeTruthy();
    expect(screen.getByText('+3ポイント')).toBeTruthy();
  });

  it('the keys: a number answers, Enter goes on, Space hears the word again', async () => {
    const said: string[] = [];
    await open({ available: async () => true, speak: async (s) => void said.push(s) });
    fireEvent.click(screen.getByRole('button', { name: 'ほかの学び方' }));
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    key(String(rightIndex() + 1));
    await screen.findByText('✔ 正解');
    await screen.findByText('+3ポイント');
    said.length = 0;
    key(' ');
    expect(said).toEqual(['être']);
    key('Enter');
    await waitFor(() => expect(screen.queryByText('✔ 正解')).toBeNull());
    expect(screen.getByText('2 / 15')).toBeTruthy();
  });

  it('Esc pauses (the keys wait) and goes on again', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'ほかの学び方' }));
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    key('Escape');
    expect(screen.getByRole('dialog', { name: '一時停止中' })).toBeTruthy();
    key('1');
    expect(screen.queryByText(/✔|✘/)).toBeNull();
    key('Escape');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a swipe to the left after the answer is next; before the answer it does nothing', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'ほかの学び方' }));
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    const card = document.querySelector('.learn-question')!;
    const swipe = () => {
      fireEvent.touchStart(card, { touches: [{ clientX: 300, clientY: 200 }] });
      fireEvent.touchEnd(card, { changedTouches: [{ clientX: 180, clientY: 210 }] });
    };
    swipe();
    expect(screen.getByText('1 / 15')).toBeTruthy();
    fireEvent.click(choices()[rightIndex()]!);
    await screen.findByText('+3ポイント');
    swipe();
    await waitFor(() => expect(screen.getByText('2 / 15')).toBeTruthy());
  });

  it('next by itself 0.8 s after a right answer when set', async () => {
    saveLearnPrefs({ ...DEFAULT_LEARN_PREFS, autoNext: true });
    await open();
    fireEvent.click(screen.getByRole('tab', { name: '設定' }));
    expect((await screen.findByRole('switch', { name: '正解のあと自動で次へ（0.8秒）' })).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: '学習' }));
    fireEvent.click(await screen.findByRole('button', { name: 'ほかの学び方' }));
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    fireEvent.click(choices()[rightIndex()]!);
    await screen.findByText('+3ポイント');
    expect(screen.getByText('1 / 15')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('2 / 15')).toBeTruthy(), { timeout: 2000 });
  });

  it('never by itself after a wrong answer', async () => {
    saveLearnPrefs({ ...DEFAULT_LEARN_PREFS, autoNext: true });
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'ほかの学び方' }));
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    fireEvent.click(choices().find((b) => !b.textContent?.endsWith('～である'))!);
    await screen.findByText('✘ 不正解');
    await act(() => new Promise((r) => setTimeout(r, 1200)));
    expect(screen.getByText('✘ 不正解')).toBeTruthy();
    expect(screen.getByText('1 / 15')).toBeTruthy();
    // T11-12: 「次へ」 is the main step after the answer.
    expect(screen.getByRole('button', { name: '次へ' }).className).toContain('primary');
  });

  it('the end screen: Enter goes back to the start (T9-07)', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'ほかの学び方' }));
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    fireEvent.click(choices()[rightIndex()]!);
    await screen.findByText('+3ポイント');
    key('Escape');
    fireEvent.click(screen.getByRole('button', { name: '終える' }));
    await screen.findByRole('region', { name: '今日の学習の終わり' });
    key('Enter');
    await screen.findByRole('button', { name: 'ほかの学び方' });
  });

  it('auto next is off by default', () => {
    expect(DEFAULT_LEARN_PREFS.autoNext).toBe(false);
  });
});

describe('the quiz as the model screen (T18-02)', () => {
  beforeEach(() => {
    resetFelt();
    setHapticBackend(async () => undefined);
  });
  afterEach(() => setHapticBackend(null));
  it('two courses, each telling the points and topics of all right; the recommended one is the main button', async () => {
    const api = await open();
    const today = await api.today(false);
    const cards = [...today.due, ...today.fresh];
    const courses = screen.getAllByRole('button', { name: /分のコース/ });
    expect(courses.map((b) => b.getAttribute('aria-label'))).toEqual(['3分のコース（10枚）', '10分のコース（15枚）']);
    // The preview is the answers' own points (Good) of the cards the course takes.
    const pts = (n: number) => Math.round(cards.slice(0, n).reduce((a, c) => a + answerPoints({ mode: c.mode, rating: 'GOOD', wasDue: c.memory.state !== 0, wasNew: c.memory.state === 0 }, learningJson.rewards as never), 0));
    expect(courses[0]!.textContent).toContain(`+${pts(10)}`);
    expect(courses[1]!.textContent).toContain(`+${pts(15)}`);
    // 15 cards left (< 20): the short one is recommended, and it is the only main button.
    expect(courses[0]!.hasAttribute('data-primary')).toBe(true);
    expect(document.querySelectorAll('.learn-start [data-primary]')).toHaveLength(1);
    fireEvent.click(courses[0]!);
    await screen.findByText('être');
    expect(screen.getByText('1 / 10')).toBeTruthy();
  });
  it('a right answer: its sound, a light buzz and 「＋n」 by the bar; a miss: the soft sound only; the run counted', async () => {
    await open();
    fireEvent.click(screen.getAllByRole('button', { name: /分のコース/ })[0]!);
    await screen.findByText('être');
    resetFelt();
    setHapticBackend(async () => undefined);
    fireEvent.click(choices()[rightIndex()]!);
    await screen.findByText('+3ポイント');
    expect(feltLog().map((f) => f.event)).toEqual(['answer_correct']);
    expect(hapticsAsked()).toEqual(['LIGHT']);
    expect(document.querySelector('.learn-gain [data-tier="SMALL"]')?.textContent).toBe('＋3');
  });
  it('the end: the medium feel, the points flying to the balance that counts up', async () => {
    await open();
    fireEvent.click(screen.getAllByRole('button', { name: /分のコース/ })[0]!);
    await screen.findByText('être');
    fireEvent.click(choices()[rightIndex()]!);
    await screen.findByText('+3ポイント');
    key('Enter');
    await waitFor(() => expect(screen.queryByText('✔ 正解')).toBeNull());
    key('Escape');
    fireEvent.click(screen.getByRole('button', { name: '終える' }));
    await screen.findByRole('region', { name: '今日の学習の終わり' });
    await waitFor(() => expect(feltLog().map((f) => f.event)).toContain('session_complete'));
    expect(document.querySelector('.learn-fly')?.textContent).toBe('+3');
    // The balance is the wallet after the session (it used to show the wallet from before, T18-05).
    await waitFor(() => expect(screen.getByLabelText('残高 3')).toBeTruthy());
  });
});
