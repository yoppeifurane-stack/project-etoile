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

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const clock = () => new Date('2027-01-05T09:00:00.000Z');
beforeEach(() => localStorage.clear());
afterEach(cleanup);

async function open(voice: Voice = { available: async () => false, speak: async () => undefined }) {
  const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
  const api = learningApi(store.learning!, clock);
  render(<Vocabulary api={api} voice={voice} time="day" />);
  // A loaded run (the whole suite) can take longer than the default second to open the save.
  await screen.findByText(/今日：復習/, undefined, { timeout: 5000 });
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

  it("today's study: one big button with its time; the top bar shows the place, the cards left and today's points", async () => {
    await open();
    const today = screen.getByRole('button', { name: /今日の学習/ });
    expect(today.textContent).toContain('約4分（15枚）');
    fireEvent.click(today);
    await screen.findByText('être');
    expect(screen.getByText('昼・図書館')).toBeTruthy();
    expect(screen.getByText('残り 15枚')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('0');
    expect(screen.getByText('今日 +0 / 150')).toBeTruthy();
  });

  it('the keys: a number answers, Enter goes on, Space hears the word again', async () => {
    const said: string[] = [];
    await open({ available: async () => true, speak: async (s) => void said.push(s) });
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    key(String(rightIndex() + 1));
    await screen.findByText('✔ 正解');
    await screen.findByText('+3 IT');
    said.length = 0;
    key(' ');
    expect(said).toEqual(['être']);
    key('Enter');
    await waitFor(() => expect(screen.queryByText('✔ 正解')).toBeNull());
    expect(screen.getByText('残り 14枚')).toBeTruthy();
  });

  it('Esc pauses (the keys wait) and goes on again', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    key('Escape');
    expect(screen.getByRole('dialog', { name: '一時停止中' })).toBeTruthy();
    key('1');
    expect(screen.queryByText(/✔|✘/)).toBeNull();
    key('Escape');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '一時停止' }));
    fireEvent.click(screen.getByRole('button', { name: '続ける' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a swipe to the left after the answer is next; before the answer it does nothing', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    const card = document.querySelector('.learn-question')!;
    const swipe = () => {
      fireEvent.touchStart(card, { touches: [{ clientX: 300, clientY: 200 }] });
      fireEvent.touchEnd(card, { changedTouches: [{ clientX: 180, clientY: 210 }] });
    };
    swipe();
    expect(screen.getByText('残り 15枚')).toBeTruthy();
    fireEvent.click(choices()[rightIndex()]!);
    await screen.findByText('+3 IT');
    swipe();
    await waitFor(() => expect(screen.getByText('残り 14枚')).toBeTruthy());
  });

  it('next by itself 0.8 s after a right answer when set', async () => {
    saveLearnPrefs({ ...DEFAULT_LEARN_PREFS, autoNext: true });
    await open();
    fireEvent.click(screen.getByRole('tab', { name: '設定' }));
    expect(((await screen.findByLabelText('正解のあと自動で次へ（0.8秒）')) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: '学習' }));
    fireEvent.click(await screen.findByRole('button', { name: '5分' }));
    await screen.findByText('être');
    fireEvent.click(choices()[rightIndex()]!);
    await screen.findByText('+3 IT');
    expect(screen.getByText('残り 15枚')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('残り 14枚')).toBeTruthy(), { timeout: 2000 });
  });

  it('never by itself after a wrong answer', async () => {
    saveLearnPrefs({ ...DEFAULT_LEARN_PREFS, autoNext: true });
    await open();
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    fireEvent.click(choices().find((b) => !b.textContent?.endsWith('～である'))!);
    await screen.findByText('✘ 不正解');
    await act(() => new Promise((r) => setTimeout(r, 1200)));
    expect(screen.getByText('✘ 不正解')).toBeTruthy();
    expect(screen.getByText('残り 15枚')).toBeTruthy();
    // T11-12: 「次へ」 is the main step after the answer.
    expect(screen.getByRole('button', { name: '次へ ▶' }).className).toContain('primary');
  });

  it('the end screen: Enter goes back to the start (T9-07)', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    fireEvent.click(choices()[rightIndex()]!);
    await screen.findByText('+3 IT');
    key('Escape');
    fireEvent.click(screen.getByRole('button', { name: '終える' }));
    await screen.findByRole('region', { name: '今日の学習の終わり' });
    key('Enter');
    await screen.findByRole('button', { name: /今日の学習/ });
  });

  it('auto next is off by default', () => {
    expect(DEFAULT_LEARN_PREFS.autoNext).toBe(false);
  });
});
