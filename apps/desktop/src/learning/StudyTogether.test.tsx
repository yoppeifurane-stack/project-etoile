/**
 * ふたりきりの勉強会 (ADR-023, docs/02 §10.13, T17-03): the entrance (closed at fan service 0 and
 * the minimal display), choosing her, the three acts, a new photo every 3 right answers and never on
 * a wrong one, the ending's order, 「やめる」 without the toast, and the points as today's study.
 */
import { feltLog } from '../ui/feel.ts';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { buildQuestion, type QueueCard, type VocabItem } from '@etoile/learning';
import { ArtContext, memoryArtLibrary, type ArtLibrary } from '../art/library.ts';
import type { StudyData } from '../ipc/protocol.ts';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { learningApi, type LearningApi } from './api.ts';
import { StudySession, type StudyApi } from './StudyTogether.tsx';
import { hapticsAsked, setHapticBackend } from '../haptics.ts';
import { currentSe } from '../stage/audio.ts';
import { audio } from '../audio/index.ts';
import { refreshUserAssets } from '../scene/userAssets.ts';
import { director } from '../scene/director.ts';
import { Vocabulary, type Voice } from './Vocabulary.tsx';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const clock = () => new Date('2027-01-05T09:00:00.000Z');
const voice: Voice = { available: async () => false, speak: async () => undefined };
const club = { colors: { primary: '#000', secondary: '#fff' } } as never;
beforeEach(() => localStorage.clear());
afterEach(cleanup);

/** A dummy PNG header (no user picture). */
function png(w: number, h: number): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => [...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]), ...chunk('IDAT', [0])]);
}

/** Her lines (one each; the wrong one tells the answer, the end one tomorrow's reviews). */
const lines = {
  start: ['はじめよっか'], right: ['正解、えらい'], streak5: ['5問連続！'], streak10: ['10問連続！'], wrong: ['惜しい。答えは{answer}'],
  act2: ['隣、いい？'], act3: ['耳を貸して'], toast: ['乾杯しよ'], end: ['明日は{reviews}枚ね'],
}; // prettier-ignore
const who = (name: string) => ({ playerId: '', name, portrait: { seed: 1, appearance: {} as never } });
const data = (cap: number, her = true): StudyData => ({
  cap,
  fanService: cap >= 4 ? 3 : cap,
  romance: 1,
  seed: '42',
  date: '2027-01-05',
  characters: [
    { key: 'eva', name: 'エヴァ', who: who('エヴァ') },
    { key: 'mio', name: 'ミオ', who: who('ミオ') },
  ],
  ...(her ? { her: { key: 'eva', name: 'エヴァ', who: who('エヴァ'), personality: 'HARDWORKER', level: 3, dating: false, lines } } : {}),
});

/** Eva's study photos: 4 of tiers 1–3 and 1 of tier 4 (the URL tells the tier). */
async function photos(): Promise<{ lib: ArtLibrary; tierOf: (url: string) => number }> {
  const lib = memoryArtLibrary();
  const tiers = new Map<string, number>();
  let w = 600;
  for (const tier of [1, 2, 3, 4]) {
    for (let i = 0; i < (tier === 4 ? 1 : 4); i++) {
      const p = await lib.studyImport(png(w++, 800), 'eva', tier, undefined, '2027-01-01');
      tiers.set(lib.studyUrl(p.hash), tier);
    }
  }
  return { lib, tierOf: (url) => tiers.get(url) ?? 0 };
}

async function learning(): Promise<LearningApi> {
  const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
  const api = learningApi(store.learning!, clock);
  await api.saveSettings({ ...(await api.settings()), modes: ['RECOG'] });
  return api;
}

const photoUrl = () => (document.querySelector('img.study-photo') as HTMLImageElement | null)?.src ?? '';
const tierNow = () => Number(document.querySelector('.study-session')!.getAttribute('data-tier'));

/** Answers the card on screen: right (the correct choice) or wrong (another one), then 「次へ」. */
async function answer(items: ReadonlyMap<string, VocabItem>, card: QueueCard, right: boolean) {
  const item = items.get(card.itemId)!;
  const q = buildQuestion(item, card.mode, [...items.values()], card.memory.reps);
  if (q.answer.kind !== 'CHOICE') throw new Error('choice expected');
  const correct = q.answer.correct;
  await waitFor(() => expect(document.querySelectorAll('button.learn-choice').length).toBeGreaterThan(1));
  const choices = [...document.querySelectorAll<HTMLButtonElement>('button.learn-choice')];
  await act(async () => {
    fireEvent.click(choices[right ? correct : (correct + 1) % choices.length]!);
  });
  await screen.findByText(right ? '✔ 正解' : /✘/);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
  });
}

async function session(api: LearningApi, lib: ArtLibrary, n: number, onEnd = vi.fn()) {
  const today = await api.today(false);
  const items = new Map((await api.items()).map((x) => [x.id, x]));
  const queue = [...today.due, ...today.fresh].slice(0, n);
  render(
    <ArtContext.Provider value={lib}>
      <StudySession api={api} voice={null} data={data(4)} club={club} queue={queue} items={items} capped={today.capped} cap={today.cap} said={new Map()} onEnd={onEnd} />
    </ArtContext.Provider>,
  );
  await waitFor(() => expect(photoUrl()).not.toBe(''));
  return { queue, items, onEnd };
}

/** The study's own haptics (T17-05); a shared button's tap is a LIGHT of its own since T18-01 (docs/06 §3.3 rule 3). */
const moments = () => hapticsAsked().filter((h) => h !== 'LIGHT');

describe('the entrance (docs/02 §10.13)', () => {
  const studyApi = (cap: number, load = vi.fn(async (k?: string) => data(cap, k !== undefined))): StudyApi & { load: typeof load } => ({ club, load });

  it('is closed with a line at fan service 0 or the minimal display (cap 0)', async () => {
    const api = await learning();
    render(
      <ArtContext.Provider value={memoryArtLibrary()}>
        <Vocabulary api={api} voice={voice} study={studyApi(0)} />
      </ArtContext.Provider>,
    );
    await screen.findByText('設定のファンサービスを1以上にすると使えます');
    expect(screen.getByRole('button', { name: 'ふつうの学習' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'ふたりきりの勉強会' })).toBeNull();
  });

  it('two big buttons; any of the mains starts a session with her', async () => {
    const api = await learning();
    const s = studyApi(4);
    const { lib } = await photos();
    render(
      <ArtContext.Provider value={lib}>
        <Vocabulary api={api} voice={voice} study={s} />
      </ArtContext.Provider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'ふたりきりの勉強会' }));
    // No affinity gate: every main has her card, with her photo count.
    await screen.findByRole('button', { name: 'ミオと勉強する' });
    await waitFor(() => expect(screen.getByText('写真 13')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'エヴァと勉強する' }));
    await waitFor(() => expect(document.querySelector('.study-session')).not.toBeNull());
    expect(s.load).toHaveBeenCalledWith('eva');
    // The heading and the tabs step aside; only 「やめる」 and the cards left on top.
    await waitFor(() => expect(screen.queryAllByRole('tab')).toEqual([]));
    expect(screen.getByRole('button', { name: 'やめる' })).toBeTruthy();
    expect(screen.getByText(/^残り \d+$/)).toBeTruthy();
  });
});

describe('the session (docs/02 §10.13)', () => {
  it('three acts by thirds; a new photo every 3 right answers, never on a wrong one', async () => {
    const api = await learning();
    const { lib, tierOf } = await photos();
    const { queue, items } = await session(api, lib, 9);
    expect(tierOf(photoUrl())).toBe(1);
    expect(tierNow()).toBe(1);
    const first = photoUrl();
    await answer(items, queue[0]!, true);
    await answer(items, queue[1]!, false);
    expect(photoUrl()).toBe(first);
    await answer(items, queue[2]!, true);
    // 3 answers given (the first third), 2 right: the next right one brings act 2's tier.
    expect(photoUrl()).toBe(first);
    await answer(items, queue[3]!, true);
    await waitFor(() => expect(tierOf(photoUrl())).toBe(2));
    expect(tierNow()).toBe(2);
    const second = photoUrl();
    await answer(items, queue[4]!, true);
    await answer(items, queue[5]!, false);
    expect(photoUrl()).toBe(second);
    await answer(items, queue[6]!, true);
    await waitFor(() => expect(tierOf(photoUrl())).toBe(3));
    expect(tierNow()).toBe(3);
  });

  it('her bubble: the start line, then a wrong answer tells the answer (docs/02 §10.13)', async () => {
    const api = await learning();
    const { lib } = await photos();
    const { queue, items } = await session(api, lib, 9);
    expect(screen.getByText('はじめよっか')).toBeTruthy();
    expect(document.querySelector('.study-says')?.textContent).toContain('エヴァ');
    await answer(items, queue[0]!, false);
    const meaning = items.get(queue[0]!.itemId)!.meanings[0]!;
    await waitFor(() => expect(document.querySelector('.study-says')?.textContent).toContain(`惜しい。答えは${meaning}`));
    await answer(items, queue[1]!, true);
    await waitFor(() => expect(document.querySelector('.study-says')?.textContent).toContain('正解、えらい'));
  });

  it('3 right answers in an act bring another photo of the same tier', async () => {
    const api = await learning();
    const { lib, tierOf } = await photos();
    const { queue, items } = await session(api, lib, 12);
    const first = photoUrl();
    await answer(items, queue[0]!, true);
    await answer(items, queue[1]!, true);
    expect(photoUrl()).toBe(first);
    await answer(items, queue[2]!, true);
    await waitFor(() => expect(photoUrl()).not.toBe(first));
    expect(tierOf(photoUrl())).toBe(1);
    // Not the one just shown again; marked seen in its own ledger.
    const seen = (await lib.studyPhotos()).filter((p) => p.tier === 1 && p.seen).length;
    expect(seen).toBe(2);
  });

  it('ends with the toast, the last photo (tier 4, NEW), her line, then the fade', async () => {
    const api = await learning();
    const { lib, tierOf } = await photos();
    const { queue, items, onEnd } = await session(api, lib, 1);
    await answer(items, queue[0]!, true);
    const toast = await screen.findByRole('button', { name: '乾杯！' });
    expect(document.querySelector('.study-final')).toBeNull();
    fireEvent.click(toast);
    const final = await screen.findByRole('button', { name: '次へ' });
    await waitFor(() => expect(tierOf(photoUrl())).toBe(4));
    expect(screen.getByText('NEW')).toBeTruthy();
    expect(screen.queryByText(/明日は\d+枚ね/)).toBeNull();
    fireEvent.click(final);
    await screen.findByText(/明日は\d+枚ね/);
    fireEvent.click(screen.getByRole('button', { name: '終える' }));
    expect(document.querySelector('.study-fade')).not.toBeNull();
    expect(onEnd).not.toHaveBeenCalled();
    await waitFor(() => expect(onEnd).toHaveBeenCalledWith(1), { timeout: 2000 });
  });

  it('「やめる」 goes back at once: no toast, no last photo; the answers count', async () => {
    const api = await learning();
    const { lib } = await photos();
    const { queue, items, onEnd } = await session(api, lib, 3);
    await answer(items, queue[0]!, true);
    fireEvent.click(screen.getByRole('button', { name: 'やめる' }));
    expect(onEnd).toHaveBeenCalledWith(1);
    expect(screen.queryByRole('button', { name: '乾杯！' })).toBeNull();
    expect((await api.today(false)).answered).toBe(1);
  });

  it('the points are the same as in today’s study (the same answer, the same scoring)', async () => {
    const api = await learning();
    const spy = vi.spyOn(api, 'answer');
    const { lib } = await photos();
    const before = (await api.today(false)).capped;
    const { queue, items } = await session(api, lib, 2);
    await answer(items, queue[0]!, true);
    await answer(items, queue[1]!, true);
    const outcomes = await Promise.all(spy.mock.results.map((r) => r.value as Promise<{ earned: number }>));
    const earned = outcomes.reduce((a, o) => a + o.earned, 0);
    expect(earned).toBeGreaterThan(0);
    expect((await api.today(false)).capped).toBe(before + earned);
    // The same verdicts as a normal session would send.
    expect(spy.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      [queue[0]!.cardId, 'CORRECT'],
      [queue[1]!.cardId, 'CORRECT'],
    ]);
  });
});

describe('the effects (T17-05, docs/06 §4.15)', () => {
  let animate: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    animate = vi.fn();
    (HTMLElement.prototype as unknown as { animate: unknown }).animate = animate;
    setHapticBackend(async () => undefined);
  });
  afterEach(() => {
    delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate;
    delete document.documentElement.dataset['motion'];
    setHapticBackend(null);
  });
  const durations = () => animate.mock.calls.map((c) => (c[1] as { duration: number }).duration);
  const shot = () => document.querySelector('.study-shot')!;
  const glass = () => Number(document.querySelector('.study-gauge')!.getAttribute('aria-valuenow'));

  it('only the photo shakes: small on a right answer, a sway on a wrong one, big with a run of 5; the phone buzzes', async () => {
    const api = await learning();
    const { lib } = await photos();
    const { queue, items } = await session(api, lib, 9);
    await answer(items, queue[0]!, true);
    expect(durations()).toEqual([150]);
    expect(animate.mock.instances[0]).toBe(shot());
    expect(moments()).toEqual(['RIGHT']);
    // The quiz's own feel (T18-02) is not added in the study session: its effects are its own (no double).
    expect(feltLog().some((f) => f.event === 'answer_correct' || f.event === 'answer_wrong')).toBe(false);
    expect(glass()).toBe(1);
    await answer(items, queue[1]!, false);
    expect(durations()).toEqual([150, 400]);
    expect(moments()).toEqual(['RIGHT']);
    expect(glass()).toBe(1);
    // Five in a row: big, a strong buzz, the flash.
    for (let i = 2; i < 7; i++) await answer(items, queue[i]!, true);
    expect(durations().slice(2)).toContain(300);
    expect(durations()[durations().length - 1]).toBe(300);
    expect(moments()[moments().length - 1]).toBe('STRONG');
    expect(document.querySelector('.study-flash')).not.toBeNull();
    expect(glass()).toBe(6);
    // The words never move.
    expect(document.querySelector('.study-glass')!.closest('.study-shot')).toBeNull();
  });

  it('the toast: the glass sound, a success buzz, the confetti; a tap still goes on', async () => {
    const api = await learning();
    const { lib } = await photos();
    const { queue, items } = await session(api, lib, 1);
    await answer(items, queue[0]!, true);
    const toast = await screen.findByRole('button', { name: '乾杯！' });
    expect(currentSe()).toBe('toast');
    expect(hapticsAsked()).toContain('TOAST');
    expect(document.querySelectorAll('.study-confetti > i').length).toBeGreaterThan(20);
    expect(glass()).toBe(1);
    fireEvent.click(toast);
    await screen.findByRole('button', { name: '次へ' });
    expect(document.querySelector('.study-confetti')).toBeNull();
  });

  it('「動きを減らす」: no shake, no confetti; the buzz follows 「振動」 alone', async () => {
    document.documentElement.dataset['motion'] = 'reduce';
    const api = await learning();
    const { lib } = await photos();
    const { queue, items } = await session(api, lib, 1);
    await answer(items, queue[0]!, true);
    await screen.findByRole('button', { name: '乾杯！' });
    expect(animate).not.toHaveBeenCalled();
    expect(document.querySelector('.study-confetti')).toBeNull();
    expect(moments()).toEqual(['RIGHT', 'TOAST']);
  });

  it('「振動」 off: no buzz', async () => {
    localStorage.setItem('etoile.a11y', JSON.stringify({ vibrate: false }));
    const api = await learning();
    const { lib } = await photos();
    const { queue, items } = await session(api, lib, 1);
    await answer(items, queue[0]!, true);
    await screen.findByRole('button', { name: '乾杯！' });
    expect(hapticsAsked()).toEqual([]);
    expect(durations()).toEqual([150]);
  });
});

describe('the voices (T17-06, docs/12 §10.4)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    director.setUserAssets([], () => '');
  });
  const ogg = (n: number) => new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0, 0, 0, 0, 0, n, n]);

  it('a slot with voices plays one with her line, in turn and never the last again; none, words only', async () => {
    const voiceSpy = vi.spyOn(audio, 'voice').mockImplementation(() => undefined);
    const api = await learning();
    const { lib } = await photos();
    const r1 = await lib.assetImport('voice', 'eva_right', ogg(1), { now: '2027-01-01' });
    const r2 = await lib.assetImport('voice', 'eva_right', ogg(2), { now: '2027-01-01' });
    await lib.assetImport('voice', 'eva_start', ogg(3), { now: '2027-01-01' });
    await refreshUserAssets(lib);
    const { queue, items } = await session(api, lib, 9);
    expect(voiceSpy.mock.calls.map((c) => c[0].key)).toEqual(['eva_start']);
    await answer(items, queue[0]!, true);
    await answer(items, queue[1]!, true);
    // A wrong answer: no voice in its slot, so words only.
    await answer(items, queue[2]!, false);
    // The next right one changes the act (its line has no voice slot), then praise again.
    await answer(items, queue[3]!, true);
    await answer(items, queue[4]!, true);
    const rights = voiceSpy.mock.calls.filter((c) => c[0].key === 'eva_right').map((c) => c[0].file);
    expect(rights.slice(0, 3)).toEqual([r1.hash, r2.hash, r1.hash]);
    expect(voiceSpy.mock.calls.some((c) => c[0].key === 'eva_wrong')).toBe(false);
  });
});
