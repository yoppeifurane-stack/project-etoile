/** T9-01: the partner beside the card — her face follows the answers; lines at key points only, and off in the settings. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ArtContext } from '../art/library.ts';
import type { PartnerData, PartnerFace } from '../ipc/protocol.ts';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { learningApi } from './api.ts';
import type { PartnerApi } from './Partner.tsx';
import { Vocabulary, type Voice } from './Vocabulary.tsx';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const clock = () => new Date('2027-01-05T09:00:00.000Z');
beforeEach(() => localStorage.clear());
afterEach(cleanup);

const lines = (tag: string) => Array.from({ length: 5 }, (_, i) => ({ fr: `${tag} fr ${i}`, ja: `${tag} ja ${i}` }));
const talk = { START: lines('START'), CORRECT: lines('CORRECT'), STREAK: lines('STREAK'), WRONG: lines('WRONG'), END: lines('END'), MILESTONE: lines('MILESTONE') };
const art = (hash: string) => ({ MAIN: { hash, crop: null } });
const faces: Partial<Record<PartnerFace, ReturnType<typeof art>>> = { NORMAL: art('normal'), SMILE: art('smile'), SHY: art('shy'), SURPRISED: art('surprised'), FRUSTRATED: art('frustrated') };
const data: PartnerData = {
  partner: { playerId: 'p1', name: 'Sophie', portrait: { seed: 1, appearance: {} as never }, art: art('base') },
  choices: [],
  speakers: [],
  bonusHere: true,
  givenToday: false,
  affinityOn: true,
  lines: { GREET: ['Bonjour'], DONE: ['Bravo'], EXAMPLE: [], EVENT: [] },
  talk,
  faces,
};
const partner: PartnerApi = { data, club: { colors: { primary: '#000', secondary: '#fff' } } as never, choose: async () => {}, session: async () => undefined };
const lib = { url: (h: string) => `art://${h}`, servesCrops: false } as never;

async function open(voice: Voice = { available: async () => false, speak: async () => undefined }, cues: string[] = []) {
  const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
  const api = learningApi(store.learning!, clock);
  render(
    <ArtContext.Provider value={lib}>
      <Vocabulary api={api} voice={voice} partner={partner} cue={(k, c) => cues.push(`${k}:${c.verdict ?? ''}`)} />
    </ArtContext.Provider>,
  );
  await screen.findByRole('button', { name: 'ほかの学び方' });
  return api;
}
const shown = () => (screen.getByRole('img', { name: 'Sophie' }) as HTMLImageElement).src;

describe('the learning jingles (T9-02)', () => {
  it('an answer cues its verdict; quitting after an answer cues the end', async () => {
    const cues: string[] = [];
    await open(undefined, cues);
    fireEvent.click(screen.getByRole('button', { name: 'ほかの学び方' }));
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    fireEvent.click(screen.getAllByRole('button').find((b) => /^\d～である$/.test(b.textContent ?? ''))!);
    await screen.findByText('✔ 正解');
    expect(cues).toEqual(['learning.answer:CORRECT']);
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    await waitFor(() => expect(screen.queryByText('✔ 正解')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'やめる' }));
    await waitFor(() => expect(cues).toEqual(['learning.answer:CORRECT', 'learning.end:']));
  });
});

describe('the partner in a session (T9-01)', () => {
  it('starts with a line; a right answer smiles and praises, the next card is back to normal', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'ほかの学び方' }));
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    expect(shown()).toBe('art://normal');
    expect(screen.getByText(/^START fr/)).toBeTruthy();
    const right = screen.getAllByRole('button').find((b) => /^\d～である$/.test(b.textContent ?? ''))!;
    fireEvent.click(right);
    await screen.findByText('✔ 正解');
    expect(shown()).toBe('art://smile');
    expect(screen.getByText(/^CORRECT fr/)).toBeTruthy();
    expect(screen.getByText(/^CORRECT ja/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    await waitFor(() => expect(shown()).toBe('art://normal'));
  });

  it('a wrong answer: surprised, and an encouraging line read aloud', async () => {
    const said: string[] = [];
    await open({ available: async () => true, speak: async (s) => void said.push(s) });
    fireEvent.click(screen.getByRole('button', { name: 'ほかの学び方' }));
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    const wrong = screen.getAllByRole('button').find((b) => b.querySelector('.learn-key') && !/～である/.test(b.textContent ?? ''))!;
    fireEvent.click(wrong);
    await screen.findByText(/✘/);
    expect(shown()).toBe('art://surprised');
    expect(screen.getByText(/^WRONG fr/)).toBeTruthy();
    expect(said.some((s) => s.startsWith('START fr'))).toBe(true);
    expect(said.some((s) => s.startsWith('WRONG fr'))).toBe(true);
  });

  it('the settings turn the lines off (her face still follows); read-aloud off speaks nothing', async () => {
    const said: string[] = [];
    await open({ available: async () => true, speak: async (s) => void said.push(s) });
    fireEvent.click(screen.getByRole('tab', { name: '設定' }));
    const speak = await screen.findByRole('switch', { name: '一言のフランス語を読み上げる' });
    fireEvent.click(speak);
    expect(speak.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByRole('switch', { name: 'パートナーの一言を出す' }));
    expect(JSON.parse(localStorage.getItem('etoile.learnPrefs') ?? '{}')).toMatchObject({ lines: false, speak: false });
    fireEvent.click(screen.getByRole('tab', { name: '学習' }));
    fireEvent.click(await screen.findByRole('button', { name: 'ほかの学び方' }));
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    fireEvent.click(screen.getAllByRole('button').find((b) => /^\d～である$/.test(b.textContent ?? ''))!);
    await screen.findByText('✔ 正解');
    expect(shown()).toBe('art://smile');
    expect(screen.queryByText(/ fr \d$/)).toBeNull();
    expect(said).toEqual([]);
  });
});

describe('the end of a session (T9-05)', () => {
  it('her smile and closing line, the right answers and time, the words to hear, the points, the affinity, tomorrow, five more minutes', async () => {
    const said: string[] = [];
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const api = learningApi(store.learning!, clock);
    const withBond: PartnerApi = { ...partner, session: async () => ({ lines: [{ name: 'Sophie', points: 2, levelUp: false, level: 1 }] }) as never };
    render(
      <ArtContext.Provider value={lib}>
        <Vocabulary api={api} voice={{ available: async () => true, speak: async (s) => void said.push(s) }} partner={withBond} cue={() => {}} />
      </ArtContext.Provider>,
    );
    await screen.findByRole('button', { name: 'ほかの学び方' });
    fireEvent.click(screen.getByRole('button', { name: 'ほかの学び方' }));
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    fireEvent.click(screen.getAllByRole('button').find((b) => /^\d～である$/.test(b.textContent ?? ''))!);
    await screen.findByText('+3ポイント');
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    await waitFor(() => expect(screen.queryByText('✔ 正解')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'やめる' }));

    await screen.findByRole('region', { name: '今日の学習の終わり' });
    expect(screen.getByText('正答率 100%（1 / 1）')).toBeTruthy();
    expect(screen.getByText(/^学習時間 \d+分\d+秒$/)).toBeTruthy();
    expect(screen.getByLabelText('ポイント +3')).toBeTruthy();
    expect(shown()).toBe('art://smile');
    await screen.findByText(/^END fr/);
    await screen.findByText(/明日の復習：\d+枚/);
    await screen.findByText(/Sophie.*2/);
    said.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'être を聞く' }));
    expect(said).toEqual(['être']);
    fireEvent.click(screen.getByRole('button', { name: 'もう5分' }));
    await screen.findByText(/^\d+ \/ \d+$/);
  });

  it('quitting before any answer goes back to the start, no end screen', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'ほかの学び方' }));
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    fireEvent.click(screen.getByRole('button', { name: 'やめる' }));
    await screen.findByRole('button', { name: 'ほかの学び方' });
    expect(screen.queryByRole('region', { name: '今日の学習の終わり' })).toBeNull();
  });
});

describe('the partner\'s size (T10-06)', () => {
  it('large on a wide screen by default; 「なし」 keeps her line but not her picture; the choice is kept', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'ほかの学び方' }));
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    expect(document.querySelector('.learn-session')!.className).toContain('size-large');
    expect(screen.getByRole('img', { name: 'Sophie' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'やめる' }));
    fireEvent.click(await screen.findByRole('tab', { name: '設定' }));
    const size = await screen.findByRole('radiogroup', { name: 'パートナーの大きさ' });
    expect(within(size).getByRole('radio', { name: '大' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(size).getByRole('radio', { name: 'なし' }));
    expect(JSON.parse(localStorage.getItem('etoile.learnPrefs') ?? '{}')).toMatchObject({ partnerSize: 'none' });
    fireEvent.click(screen.getByRole('tab', { name: '学習' }));
    fireEvent.click(await screen.findByRole('button', { name: 'ほかの学び方' }));
    fireEvent.click(screen.getByRole('button', { name: '5分' }));
    await screen.findByText('être');
    expect(document.querySelector('.learn-session')!.className).toContain('size-none');
    expect(screen.queryByRole('img', { name: 'Sophie' })).toBeNull();
    expect(screen.getByText(/^START fr \d$/)).toBeTruthy();
  });
});
