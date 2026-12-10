/** T5-07: the learning screen over a real learning.db (sql.js) with a fixed clock. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { learningApi } from './api.ts';
import { Vocabulary, type Voice } from './Vocabulary.tsx';
import { isOn } from '../ui/testControls.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const clock = () => new Date('2027-01-05T09:00:00.000Z');
afterEach(cleanup);
const silent: Voice = { available: async () => false, speak: async () => undefined };

async function setup() {
  const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
  const api = learningApi(store.learning!, clock);
  await fifteenWords(api, store.learning! as never);
  return api;
}

/** 15 new words waiting (T23-02), the day these tests were written for. */
async function fifteenWords(api: { moment(): Promise<{ day: string }> }, db: { execBatch(s: { sql: string; params?: unknown[] }[]): Promise<void> }) {
  const { day } = await api.moment();
  await db.execBatch([{ sql: 'UPDATE learning_profile SET word_bank = 15, word_bank_date = ? WHERE id = 1', params: [day] }]);
}


describe('learning screen (T5-07)', () => {
  it('a session: the first word, a right answer earns 3 points and shows the word', async () => {
    const api = await setup();
    render(<Vocabulary api={api} voice={silent} />);
    await screen.findByRole('button', { name: 'ほかの学び方' });
    expect(screen.getByText(/聞き取りの問題は出しません/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ほかの学び方' }));
    // Today's counts are in the sheet with the other ways (T18-04: the start under 200 characters).
    expect(screen.getByText('今日：復習 0枚・新しいカード 15枚')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    // Recognition of a1-0001 « être »: the right meaning is one of four.
    await screen.findByText('être');
    const right = screen.getAllByRole('button').find((b) => /^\d～である$/.test(b.textContent ?? ''));
    expect(right).toBeTruthy();
    fireEvent.click(right!);
    await screen.findByText('✔ 正解');
    await screen.findByText('+3ポイント');
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    await waitFor(() => expect(screen.queryByText('✔ 正解')).toBeNull());
  });

  it('typing: the accent buttons insert at the cursor; accents only is a partial answer', async () => {
    const api = await setup();
    // Recognition only by default since T23-09: switch the typed form on.
    await api.saveSettings({ ...(await api.settings()), modes: ['RECOG', 'RECALL'] });
    // Open the recall card of « être » by answering its recognition card.
    const today = await api.today(false);
    await api.answer(today.fresh[0]!.cardId, 'CORRECT', 2000);
    const t2 = await api.today(false);
    expect(t2.fresh.some((c) => c.mode === 'RECALL')).toBe(true);
    render(<Vocabulary api={api} voice={silent} />);
    await screen.findByRole('button', { name: 'ほかの学び方' });
    fireEvent.click(screen.getByRole('button', { name: 'ほかの学び方' }));
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    // The word's other forms come first: recall of être (typed).
    const box = (await screen.findByLabelText('答え')) as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'tre' } });
    box.setSelectionRange(0, 0);
    fireEvent.click(within(screen.getByLabelText('アクセント記号')).getByRole('button', { name: 'ê' }));
    expect(box.value).toBe('être');
    fireEvent.change(box, { target: { value: 'etre' } });
    fireEvent.click(screen.getByRole('button', { name: '答える' }));
    await screen.findByText('△ アクセントの誤り');
  });

  it('statistics without a streak, a CSV deck, and the bonus setting', async () => {
    const api = await setup();
    render(<Vocabulary api={api} voice={silent} />);
    fireEvent.click(screen.getByRole('tab', { name: '統計' }));
    await screen.findByText('今月の学習日数：0日');
    expect(screen.queryByText(/連続/)).toBeNull();
    // T12-16: row cards in white panels, no tables.
    expect(document.querySelector('.learn-stats table')).toBeNull();
    expect(within(screen.getByRole('list', { name: '覚えた語数' })).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(within(screen.getByRole('list', { name: '復習の予定' })).getAllByRole('listitem')[0]!.textContent).toMatch(/^今日\d+$/);
    fireEvent.click(screen.getByRole('tab', { name: 'デッキ' }));
    await screen.findByText(/Core A1/);
    const file = new File(['fr,ja\nla défense,守備\nun blitz,ブリッツ\n,x\n'], 'football.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText('CSV ファイル'), { target: { files: [file] } });
    await screen.findByText(/2語を読み込みました。 読み込まなかった行：4（フランス語なし）/);
    await screen.findByText(/football/);
    // A deck is switched with a toggle (T12-16).
    expect(isOn(/^football/)).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: '設定' }));
    fireEvent.click(within(await screen.findByRole('radiogroup', { name: '学習ボーナスの強さ' })).getByRole('radio', { name: /控えめ/ }));
    await waitFor(async () => expect((await api.settings()).bonusStrength).toBe('MODEST'));
  });
});

describe('the question forms (T9-09)', () => {
  it('seven forms, recognition only by default (T23-09); a form switched on or off is saved; the statistics show the forms asked', async () => {
    const api = await setup();
    render(<Vocabulary api={api} voice={silent} />);
    fireEvent.click(screen.getByRole('tab', { name: '設定' }));
    const box = (name: string) => screen.getByRole('switch', { name });
    await screen.findByText('出題する形式');
    expect(['意味を選ぶ', 'フランス語で書く', '聞いて意味を選ぶ', '空所に入る語を選ぶ'].map((n) => isOn(n))).toEqual([true, false, false, false]);
    expect(['聞いて書く', '正しい発音を選ぶ', 'le か la か'].map((n) => isOn(n))).toEqual([false, false, false]);
    fireEvent.click(box('空所に入る語を選ぶ'));
    await waitFor(async () => expect((await api.settings()).modes).toEqual(['RECOG', 'CONTEXT']));
    fireEvent.click(box('le か la か'));
    await waitFor(async () => expect((await api.settings()).modes).toEqual(['RECOG', 'GENDER', 'CONTEXT']));
    fireEvent.click(screen.getByRole('tab', { name: '統計' }));
    await screen.findByText('le か la か');
    expect(screen.queryByText('聞いて意味を選ぶ')).toBeNull();
    expect(screen.queryByText('正しい発音を選ぶ')).toBeNull();
  });
  it('the last form on cannot be switched off', async () => {
    const api = await setup();
    await api.saveSettings({ ...(await api.settings()), modes: ['RECALL'] });
    render(<Vocabulary api={api} voice={silent} />);
    fireEvent.click(screen.getByRole('tab', { name: '設定' }));
    expect(((await screen.findByRole('switch', { name: 'フランス語で書く' })) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/新しい語は出ません/)).toBeTruthy();
  });
});

describe('the entrance (T12-07)', () => {
  it('the rank badge, the goal bar and a big button per form; a form button asks only that form', async () => {
    const api = await setup();
    render(<Vocabulary api={api} voice={silent} />);
    await screen.findByText('次の A2 まであと 500 語');
    expect(screen.getByText('A1')).toBeTruthy();
    expect(screen.getByText('今日の目標 0/15')).toBeTruthy();
    // The forms' buttons are in 「ほかの学び方」 since T18-02 (the courses are the start's main step).
    // The first rank is recorded silently: no rank-up on the first visit.
    await waitFor(async () => expect((await api.rank()).seen).toBe('A1'));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ほかの学び方' }));
    const recog = screen.getByRole('button', { name: /^意味を選ぶ/ });
    // Without a voice the listening form is not offered.
    expect(screen.queryByRole('button', { name: /^聞いて意味を選ぶ/ })).toBeNull();
    expect(recog.textContent).toMatch(/今日 \d+枚/);
    expect(recog.textContent).toMatch(/\+\d+ポイント/);
    // One kind of points (T12-19): no kind on the button, only the points.
    expect(recog.textContent).not.toMatch(/IT|TD|MP/);
    // Only the forms asked have a button: recognition only by default (T23-09).
    expect(screen.queryByRole('button', { name: /^空所に入る語を選ぶ/ })).toBeNull();
    fireEvent.click(recog);
    await screen.findByText('être');
  });

  it('a step above the one last shown is celebrated once', async () => {
    const real = await setup();
    let seen: string | null = 'A1';
    const api = {
      ...real,
      rank: async () => ({ ...(await real.rank()), rank: { cefr: 'A2' as const, learned: 500, toNext: 700, progress: 0, next: { cefr: 'B1' as const, words: 1200 } }, seen: seen as 'A1' | null, up: seen === 'A1' }),
      markRank: async (c: 'A1' | 'A2' | 'B1' | 'B2' | 'C1') => void (seen = c),
    };
    render(<Vocabulary api={api} voice={silent} />);
    const dialog = await screen.findByRole('dialog', { name: 'フランス語ランクが A2 になりました' });
    fireEvent.click(within(dialog).getByRole('button', { name: '閉じる' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(seen).toBe('A2');
  });
});

describe("the new words' pace (T23-02)", () => {
  async function fresh() {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    return learningApi(store.learning!, clock);
  }

  it('the words met out of the built-in ones and the time to one round; 「今日の分を全部」 takes every card', async () => {
    const api = await fresh();
    render(<Vocabulary api={api} voice={silent} />);
    await screen.findByText('0／6160語 · あと約4年');
    const all = screen.getByRole('button', { name: '今日の分を全部、59枚' });
    expect(all.textContent).toContain('約6分 · 59枚');
    fireEvent.click(all);
    await screen.findByText('1 / 59');
  });

  it('「1周の目安」 at 6 years brings fewer new words', async () => {
    const api = await fresh();
    render(<Vocabulary api={api} voice={silent} />);
    fireEvent.click(screen.getByRole('tab', { name: '設定' }));
    const pace = await screen.findByRole('combobox', { name: '1周の目安' });
    expect((pace as HTMLSelectElement).value).toBe('4');
    fireEvent.change(pace, { target: { value: '6' } });
    await waitFor(async () => expect((await api.settings()).paceYears).toBe(6));
    // 14 days of 6,160 words over 6 years: 39 words.
    expect((await api.today(false)).fresh.length).toBe(39);
  });
});
