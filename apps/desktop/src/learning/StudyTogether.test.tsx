/**
 * ふたりきりの勉強会 (ADR-023, docs/02 §10.13, T17-03): the entrance (closed at fan service 0 and
 * the minimal display), choosing her, the three acts, a new photo every 3 right answers and never on
 * a wrong one, the ending's order, 「やめる」 without the toast, and the points as today's study.
 * T17-09: no lines on screen (her voices only), nothing over the photo after an answer — a right one
 * goes on by itself in 0.7 s, a wrong one is one line of the answer that a tap takes on.
 */
import { feltLog } from '../ui/feel.ts';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { buildQuestion, withArticle, type QueueCard, type VocabItem } from '@etoile/learning';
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
// A right answer goes on after 0.7 s and a missed one waits for a tap: the sessions take a few seconds.
vi.setConfig({ testTimeout: 30_000 });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A dummy PNG header (no user picture). */
function png(w: number, h: number): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => [...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]), ...chunk('IDAT', [0])]);
}

const who = (name: string) => ({ playerId: '', name, portrait: { seed: 1, appearance: {} as never } });
const data = (cap: number, her = true): StudyData => ({
  cap,
  minimal: false,
  fanService: cap >= 4 ? 3 : cap,
  romance: 1,
  seed: '42',
  date: '2027-01-05',
  characters: [
    { key: 'eva', name: 'エヴァ', who: who('エヴァ') },
    { key: 'mio', name: 'ミオ', who: who('ミオ') },
  ],
  ...(her ? { her: { key: 'eva', name: 'エヴァ', who: who('エヴァ'), personality: 'HARDWORKER', level: 3, dating: false } } : {}),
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

/** The question on screen and its choices (once they are there). */
async function choicesOf(items: ReadonlyMap<string, VocabItem>, card: QueueCard) {
  const item = items.get(card.itemId)!;
  const q = buildQuestion(item, card.mode, [...items.values()], card.memory.reps);
  if (q.answer.kind !== 'CHOICE') throw new Error('choice expected');
  await waitFor(() => expect(document.querySelectorAll('button.learn-choice').length).toBeGreaterThan(1));
  const choices = [...document.querySelectorAll<HTMLButtonElement>('button.learn-choice')];
  // A card that came back has its new memory (other choices): the development server marks the right one.
  const marked = choices.findIndex((c) => c.hasAttribute('data-dev-right'));
  return { item, correct: marked >= 0 ? marked : q.answer.correct, choices, view: document.querySelector('.learn-question')! };
}

/**
 * Answers the card on screen (T17-09): right — it goes on by itself; wrong — the one line of the
 * answer, tapped to go on.
 */
async function answer(items: ReadonlyMap<string, VocabItem>, card: QueueCard, right: boolean) {
  const { correct, choices, view } = await choicesOf(items, card);
  await act(async () => {
    fireEvent.click(choices[right ? correct : (correct + 1) % choices.length]!);
  });
  if (!right) {
    const line = await screen.findByRole('button', { name: /^正解：/ });
    // Once scored, the line's tap goes on (a tap before the score is in waits).
    await waitFor(() => {
      fireEvent.click(line);
      expect(view.isConnected).toBe(false);
    });
    return;
  }
  await waitFor(() => expect(view.isConnected).toBe(false), { timeout: 3000 });
}

async function session(api: LearningApi, lib: ArtLibrary, n: number, onEnd = vi.fn()) {
  const today = await api.today(false);
  const items = new Map((await api.items()).map((x) => [x.id, x]));
  const queue = [...today.due, ...today.fresh].slice(0, n);
  render(
    <ArtContext.Provider value={lib}>
      <StudySession api={api} voice={null} data={data(4)} club={club} queue={queue} items={items} capped={today.capped} said={new Map()} onEnd={onEnd} />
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

  it('a study day (T23-03): the session over, the day ends and the game goes on to the next day', async () => {
    const api = await learning();
    const { lib } = await photos();
    const ends: boolean[] = [];
    render(
      <ArtContext.Provider value={lib}>
        <Vocabulary api={api} voice={voice} study={studyApi(4)} day={{ can: true, end: (home) => void ends.push(home) }} />
      </ArtContext.Provider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'ふたりきりの勉強会' }));
    fireEvent.click(await screen.findByRole('button', { name: 'エヴァと勉強する' }));
    await waitFor(() => expect(document.querySelectorAll('button.learn-choice').length).toBeGreaterThan(1));
    await act(async () => {
      fireEvent.click(document.querySelector<HTMLButtonElement>('button.learn-choice')!);
    });
    await waitFor(async () => expect((await api.today(false)).answered).toBe(1));
    fireEvent.click(screen.getByRole('button', { name: 'やめる' }));
    await waitFor(() => expect(ends).toEqual([true]));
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
    await waitFor(() => expect(screen.getByRole('button', { name: 'エヴァの写真を追加' }).textContent).toBe('写真 13 ＋'));
    fireEvent.click(screen.getByRole('button', { name: 'エヴァと勉強する' }));
    await waitFor(() => expect(document.querySelector('.study-session')).not.toBeNull());
    expect(s.load).toHaveBeenCalledWith('eva');
    // The heading and the tabs step aside; only 「やめる」 and the cards left on top.
    await waitFor(() => expect(screen.queryAllByRole('tab')).toEqual([]));
    expect(screen.getByRole('button', { name: 'やめる' })).toBeTruthy();
    expect(screen.getByText(/^残り \d+$/)).toBeTruthy();
  });

  it('「写真 n ＋」 beside her card opens her photos\' sheet (not the session); its close counts again (T17-10)', async () => {
    const api = await learning();
    const s = studyApi(4);
    const { lib } = await photos();
    render(
      <ArtContext.Provider value={lib}>
        <Vocabulary api={api} voice={voice} study={s} />
      </ArtContext.Provider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'ふたりきりの勉強会' }));
    const add = await screen.findByRole('button', { name: 'エヴァの写真を追加' });
    await waitFor(() => expect(add.textContent).toBe('写真 13 ＋'));
    // Beside the card's button, never inside it.
    expect(add.closest('.study-card-pick')).toBeNull();
    expect(add.closest('li')!.querySelector('.study-card-pick')).not.toBeNull();
    fireEvent.click(add);
    const sheet = await screen.findByRole('dialog', { name: 'エヴァの写真' });
    expect(document.querySelector('.study-session')).toBeNull();
    const plus = within(sheet).getByRole('button', { name: '段階2 水着に写真を追加' });
    await act(async () => {
      fireEvent.change(plus.nextElementSibling!, { target: { files: [new File([png(990, 900) as Uint8Array<ArrayBuffer>], 'a.png'), new File([png(991, 900) as Uint8Array<ArrayBuffer>], 'b.png')] } });
    });
    await waitFor(() => expect(within(sheet).getByText('6枚')).toBeTruthy());
    fireEvent.click(within(sheet).getAllByRole('button', { name: '閉じる' }).at(-1)!);
    await waitFor(() => expect(screen.getByRole('button', { name: 'エヴァの写真を追加' }).textContent).toBe('写真 15 ＋'));
    expect(s.load).not.toHaveBeenCalledWith('eva');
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

  it('no lines on screen: no bubble from the start, on an answer, at the toast or at the end (T17-09)', async () => {
    const api = await learning();
    const { lib } = await photos();
    const { queue, items } = await session(api, lib, 2);
    const noWords = () => {
      expect(document.querySelector('.study-bubble, .study-says, .study-end-line')).toBeNull();
      expect(document.querySelector('.learn-feedback')).toBeNull();
    };
    noWords();
    await answer(items, queue[0]!, true);
    noWords();
    await answer(items, queue[1]!, true);
    fireEvent.click(await screen.findByRole('button', { name: '乾杯！' }));
    noWords();
    fireEvent.click(await screen.findByRole('button', { name: '終える' }));
    noWords();
  });

  it('a right answer: lit green, no explanation and no 「次へ」; the next question after 0.7 s (fake timers)', async () => {
    const api = await learning();
    const spy = vi.spyOn(api, 'answer');
    const { lib } = await photos();
    const { queue, items } = await session(api, lib, 3);
    const { correct, choices, view } = await choicesOf(items, queue[0]!);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await act(async () => {
        fireEvent.click(choices[correct]!);
      });
      await act(async () => {
        await spy.mock.results[0]!.value;
      });
      expect(choices[correct]!.className).toContain('right');
      expect(document.querySelector('.learn-feedback')).toBeNull();
      expect(screen.queryByRole('button', { name: '次へ' })).toBeNull();
      expect(document.querySelector('.study-wrong')).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(600);
      });
      expect(view.isConnected).toBe(true);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(150);
      });
      expect(view.isConnected).toBe(false);
    } finally {
      vi.useRealTimers();
    }
    expect(document.querySelector('.learn-question')).not.toBeNull();
  });

  it('a wrong answer: the card folds to one line of the answer; only a tap goes on, never by itself', async () => {
    const api = await learning();
    const spy = vi.spyOn(api, 'answer');
    const { lib } = await photos();
    const { queue, items } = await session(api, lib, 3);
    const { item, correct, choices, view } = await choicesOf(items, queue[0]!);
    await act(async () => {
      fireEvent.click(choices[(correct + 1) % choices.length]!);
    });
    await act(async () => {
      await spy.mock.results[0]!.value;
    });
    const line = screen.getByRole('button', { name: /^正解：/ });
    expect(line.textContent).toBe(`正解：${withArticle(item)}（${item.meanings[0]}）`);
    // The card and its choices are folded; no explanation, no 「次へ」.
    expect(document.querySelector('.learn-card')).toBeNull();
    expect(document.querySelectorAll('button.learn-choice').length).toBe(0);
    expect(document.querySelector('.learn-feedback')).toBeNull();
    expect(screen.queryByRole('button', { name: '次へ' })).toBeNull();
    await sleep(1000);
    expect(view.isConnected).toBe(true);
    // A tap anywhere on the screen (here the photo) goes on.
    fireEvent.click(document.querySelector('.study-shot')!);
    await waitFor(() => expect(view.isConnected).toBe(false));
    expect(document.querySelector('.study-wrong')).toBeNull();
  });

  it('portrait: her photo frame ends above the answers (T23-07, T24-05); a miss keeps it; the toast and the end keep it too (T23-08)', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} }));
    // On a 375×667 screen: the card's top at 440 and its choices' top at 520 with four choices; 611 once
    // a miss folds it to one line (no choices then).
    let glassTop = 440;
    let answersTop = 520;
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = this.classList.contains('study-glass') ? glassTop : this.classList.contains('learn-answers') ? answersTop : 0;
      return { top, bottom: 667, left: 0, right: 375, width: 375, height: 667 - top, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    try {
      const api = await learning();
      const spy = vi.spyOn(api, 'answer');
      const { lib } = await photos();
      const { queue, items } = await session(api, lib, 2);
      const space = () => (document.querySelector('.study-session') as HTMLElement).style.getPropertyValue('--study-card-space');
      await waitFor(() => expect(space()).toBe('153px'));
      // T24-05: from the choices' top (520), not the card's (440, that was 233px); the word's part 80px.
      expect((document.querySelector('.study-session') as HTMLElement).style.getPropertyValue('--study-word-space')).toBe('80px');
      expect(document.querySelector('.study-shade')?.getAttribute('aria-hidden')).toBe('true');
      const { correct, choices } = await choicesOf(items, queue[0]!);
      glassTop = 611;
      answersTop = 667;
      await act(async () => {
        fireEvent.click(choices[(correct + 1) % choices.length]!);
      });
      await act(async () => {
        await spy.mock.results[0]!.value;
      });
      expect(document.querySelector('.learn-question.missed')).not.toBeNull();
      expect(space()).toBe('153px');
      fireEvent.click(screen.getByRole('button', { name: /^正解：/ }));
      // The last cards (the second, then the missed one again) right: the toast, whole screen again.
      glassTop = 440;
      answersTop = 520;
      await answer(items, queue[1]!, true);
      await answer(items, queue[0]!, true);
      await waitFor(() => expect(document.querySelector('.study-session')!.getAttribute('data-phase')).not.toBe('QUIZ'));
      // T23-08: no card at the toast, her photo where it was, whole (contained at the frame's foot).
      expect(document.querySelector('.study-glass')).toBeNull();
      expect(space()).toBe('153px');
      // No card, no word on her photo: no shade over her toast and last photo.
      expect(document.querySelector('.study-shade')).toBeNull();
      const img = document.querySelector<HTMLImageElement>('img.study-photo')!;
      expect([img.style.objectFit, img.style.objectPosition]).toEqual(['contain', '50% 100%']);
      fireEvent.click(document.querySelector('.study-toast')!);
      await waitFor(() => expect(document.querySelector('.study-final')).not.toBeNull());
      expect(space()).toBe('153px');
      expect(document.querySelector<HTMLImageElement>('img.study-photo')!.style.objectFit).toBe('contain');
    } finally {
      rect.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('portrait: an answered card is not measured, so a right answer does not move her photo (T23-09)', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} }));
    const observers: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          observers.push(cb);
        }
        observe() {}
        disconnect() {}
      },
    );
    // Four choices: the card's top at 440, the choices' at 520; a right answer drops the 「わからない」 row
    // (the card's top 497, the choices' 560).
    let glassTop = 440;
    let answersTop = 520;
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = this.classList.contains('study-glass') ? glassTop : this.classList.contains('learn-answers') ? answersTop : 0;
      return { top, bottom: 667, left: 0, right: 375, width: 375, height: 667 - top, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    try {
      const api = await learning();
      const spy = vi.spyOn(api, 'answer');
      const { lib } = await photos();
      const { queue, items } = await session(api, lib, 2);
      const space = () => (document.querySelector('.study-session') as HTMLElement).style.getPropertyValue('--study-card-space');
      await waitFor(() => expect(space()).toBe('153px'));
      const { correct, choices } = await choicesOf(items, queue[0]!);
      glassTop = 497;
      answersTop = 560;
      await act(async () => {
        fireEvent.click(choices[correct]!);
      });
      await act(async () => {
        await spy.mock.results[0]!.value;
      });
      expect(document.querySelector('.learn-question.answered')).not.toBeNull();
      act(() => observers.forEach((f) => f()));
      expect(space()).toBe('153px');
    } finally {
      rect.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('her photo whole (T23-08): contained at the frame foot, never zoomed; her blurred copy behind, the same picture, hidden from readers', async () => {
    const api = await learning();
    const { lib } = await photos();
    await session(api, lib, 3);
    const img = document.querySelector<HTMLImageElement>('img.study-photo')!;
    expect(img.style.objectFit).toBe('contain');
    // At the foot (the vertical position is 100%) and in the middle across.
    expect(img.style.objectPosition).toBe('50% 100%');
    expect(img.style.transform).toBe('');
    const blur = document.querySelector<HTMLImageElement>('.study-backdrop img.study-photo-blur')!;
    expect(blur.src).toBe(img.src);
    expect(blur.alt).toBe('');
    expect(blur.closest('[aria-hidden=true]')).not.toBeNull();
    // Behind the frame and the card (before them in the session).
    const order = [...document.querySelector('.study-session')!.children].map((e) => e.className);
    expect(order.indexOf('study-backdrop')).toBeLessThan(order.indexOf('study-stage'));
  });

  it('the card (T23-08): its top is clear (no glass), the answers are glass; the photo never zoomed, the blurred copy alone', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'screens.css'), 'utf8');
    const rule = (sel: string) => {
      const at = css.indexOf(`\n${sel} {`);
      expect(at, sel).toBeGreaterThanOrEqual(0);
      return css.slice(at, css.indexOf('}', at));
    };
    const card = rule('.study-glass');
    expect(card).toMatch(/background: transparent/);
    expect(card).not.toMatch(/backdrop-filter/);
    const answers = rule('.study-glass .learn-choices,\n.study-glass .learn-typed');
    expect(answers).toMatch(/backdrop-filter: blur/);
    expect(answers).toMatch(/background: rgba\(255, 255, 255/);
    const photo = rule('.study-photo');
    expect(photo).toMatch(/object-fit: contain/);
    expect(photo).toMatch(/object-position: 50% 100%/);
    expect(photo).not.toMatch(/animation|transform/);
    expect(rule('.study-photo-blur')).toMatch(/animation: study-zoom/);
    // The last photo with a mouse on it: the tap over it keeps no colour (a button hover turned it white).
    expect(rule('.study-session .study-final:hover:not(:disabled)')).toMatch(/background: transparent/);
  });

  it('a missed card comes back once at the end, scored as today (the same api.answer calls)', async () => {
    const api = await learning();
    const spy = vi.spyOn(api, 'answer');
    const { lib } = await photos();
    const { queue, items } = await session(api, lib, 2);
    await answer(items, queue[0]!, false);
    await answer(items, queue[1]!, true);
    await answer(items, queue[0]!, true);
    await screen.findByRole('button', { name: '乾杯！' });
    expect(spy.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      [queue[0]!.cardId, 'WRONG'],
      [queue[1]!.cardId, 'CORRECT'],
      [queue[0]!.cardId, 'CORRECT'],
    ]);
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

  it('ends with the toast, the last photo (tier 4, NEW), then the fade (no closing line, T17-09)', async () => {
    const api = await learning();
    const { lib, tierOf } = await photos();
    const { queue, items, onEnd } = await session(api, lib, 1);
    await answer(items, queue[0]!, true);
    const toast = await screen.findByRole('button', { name: '乾杯！' });
    expect(document.querySelector('.study-final')).toBeNull();
    fireEvent.click(toast);
    const final = await screen.findByRole('button', { name: '終える' });
    await waitFor(() => expect(tierOf(photoUrl())).toBe(4));
    expect(screen.getByText('NEW')).toBeTruthy();
    fireEvent.click(final);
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
    await screen.findByRole('button', { name: '終える' });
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

  it('a slot with voices plays one in turn and never the last again; an empty slot is silence', async () => {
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
    // A wrong answer: no voice in its slot, so silence.
    await answer(items, queue[2]!, false);
    // The next right one changes the act: praise's voice (an act has no slot of its own).
    await answer(items, queue[3]!, true);
    const rights = voiceSpy.mock.calls.filter((c) => c[0].key === 'eva_right').map((c) => c[0].file);
    expect(rights).toEqual([r1.hash, r2.hash, r1.hash]);
    expect(voiceSpy.mock.calls.some((c) => c[0].key === 'eva_wrong')).toBe(false);
  });

  it('every scene plays its voice with no line on screen: start, right, wrong, toast, the end on the last photo (T17-09)', async () => {
    const voiceSpy = vi.spyOn(audio, 'voice').mockImplementation(() => undefined);
    const api = await learning();
    const { lib } = await photos();
    let n = 10;
    for (const scene of ['start', 'right', 'wrong', 'toast', 'end']) await lib.assetImport('voice', `eva_${scene}`, ogg(n++), { now: '2027-01-01' });
    await refreshUserAssets(lib);
    const { queue, items } = await session(api, lib, 2);
    await answer(items, queue[0]!, true);
    await answer(items, queue[1]!, false);
    await answer(items, queue[1]!, true);
    const toast = await screen.findByRole('button', { name: '乾杯！' });
    expect(voiceSpy.mock.calls.map((c) => c[0].key)).toEqual(['eva_start', 'eva_right', 'eva_wrong', 'eva_right', 'eva_toast']);
    fireEvent.click(toast);
    await screen.findByRole('button', { name: '終える' });
    await waitFor(() => expect(voiceSpy.mock.calls.map((c) => c[0].key).at(-1)).toBe('eva_end'));
    expect(document.querySelector('.study-bubble')).toBeNull();
  });
});
