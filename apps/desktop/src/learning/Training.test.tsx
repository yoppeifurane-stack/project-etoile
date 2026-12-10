/**
 * The training (ADR-027, docs/02 §10.15, T24-03): her training photo changes every 5 right answers and
 * never on a wrong one; the stand-ins (her costume, her base picture; the clear's own); the 「最小」
 * display shows the place and not her; her voices only from fan service 1; the end's clear, its line,
 * 「今日はここまで」 (the next day) and 「もう少し続ける」; the points and the topics as today's study.
 * T24-04: the screen opens on the training (two big buttons, today's study a link at the bottom), and
 * the first hour makes the main met in the prologue the partner.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { buildQuestion, type QueueCard, type VocabItem } from '@etoile/learning';
import { ArtContext, memoryArtLibrary, type ArtLibrary } from '../art/library.ts';
import type { PartnerData, StudyData } from '../ipc/protocol.ts';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { learningApi, type LearningApi } from './api.ts';
import {
  TrainingSession,
  type TrainingDay,
  type TrainingHer,
  type TrainingSettings,
} from './Training.tsx';
import { QuestionView, Vocabulary, type Voice } from './Vocabulary.tsx';
import type { PartnerApi } from './Partner.tsx';
import type { StudyApi } from './StudyTogether.tsx';
import { audio } from '../audio/index.ts';
import { refreshUserAssets } from '../scene/userAssets.ts';
import { director } from '../scene/director.ts';
import { feltLog, resetFelt } from '../ui/feel.ts';
import { fmt } from './Card.tsx';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const clock = () => new Date('2027-01-05T09:00:00.000Z');
const voice: Voice = { available: async () => false, speak: async () => undefined };
const club = { colors: { primary: '#000', secondary: '#fff' } } as never;
beforeEach(() => {
  localStorage.clear();
  resetFelt();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  director.setUserAssets([], () => '');
});
vi.setConfig({ testTimeout: 30_000 });

/** A dummy PNG header (no user picture). */
function png(w: number, h: number): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => [
    ...u32(data.length),
    ...[...type].map((c) => c.charCodeAt(0)),
    ...data,
    0,
    0,
    0,
    0,
  ];
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]),
    ...chunk('IDAT', [0]),
  ]);
}
const ogg = (n: number) => new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0, 0, 0, 0, 0, n, n]);

const who = (name: string) => ({
  playerId: 'p1',
  name,
  portrait: { seed: 1, appearance: {} as never },
});
const eva = (costume = false): TrainingHer => ({
  key: 'eva',
  name: 'エヴァ',
  who: who('エヴァ'),
  ...(costume ? { costume: { MAIN: { hash: 'casual', crop: null } } } : {}),
});
const settings = (o: Partial<TrainingSettings> = {}): TrainingSettings => ({
  fanService: 1,
  minimal: false,
  seed: '42',
  date: '2027-01-05',
  ...o,
});

/** Eva's training photos and clear images (dummies), their hashes in order. */
async function photos(
  training: number,
  clear = 0,
): Promise<{ lib: ArtLibrary; training: string[]; clear: string[] }> {
  const lib = memoryArtLibrary();
  const t: string[] = [];
  const c: string[] = [];
  let w = 600;
  for (let i = 0; i < training; i++)
    t.push((await lib.studyImport(png(w++, 900), 'eva', 5, undefined, '2027-01-01')).hash);
  for (let i = 0; i < clear; i++)
    c.push((await lib.studyImport(png(w++, 900), 'eva', 6, undefined, '2027-01-01')).hash);
  return { lib, training: t, clear: c };
}

async function learning(): Promise<LearningApi> {
  const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
  const api = learningApi(store.learning!, clock);
  await api.saveSettings({ ...(await api.settings()), modes: ['RECOG'] });
  return api;
}

/** The photo on top (the last layer of the frame): a photo's hash, or COSTUME / BASE. */
const topPhoto = () =>
  [...document.querySelectorAll('.study-shot .training-layer')]
    .at(-1)
    ?.getAttribute('data-photo') ?? '';

async function choicesOf(items: ReadonlyMap<string, VocabItem>, card: QueueCard) {
  const item = items.get(card.itemId)!;
  const q = buildQuestion(item, card.mode, [...items.values()], card.memory.reps);
  if (q.answer.kind !== 'CHOICE') throw new Error('choice expected');
  await waitFor(() =>
    expect(document.querySelectorAll('button.learn-choice').length).toBeGreaterThan(1),
  );
  const choices = [...document.querySelectorAll<HTMLButtonElement>('button.learn-choice')];
  const marked = choices.findIndex((c) => c.hasAttribute('data-dev-right'));
  return {
    correct: marked >= 0 ? marked : q.answer.correct,
    choices,
    view: document.querySelector('.learn-question')!,
  };
}

/** Answers the card on screen: right goes on by itself; wrong is one line, tapped to go on. */
async function answer(items: ReadonlyMap<string, VocabItem>, card: QueueCard, right: boolean) {
  const { correct, choices, view } = await choicesOf(items, card);
  await act(async () => {
    fireEvent.click(choices[right ? correct : (correct + 1) % choices.length]!);
  });
  if (!right) {
    const line = await screen.findByRole('button', { name: /^正解：/ });
    await waitFor(() => {
      fireEvent.click(line);
      expect(view.isConnected).toBe(false);
    });
    return;
  }
  await waitFor(() => expect(view.isConnected).toBe(false), { timeout: 3000 });
}

async function session(
  api: LearningApi,
  lib: ArtLibrary,
  n: number,
  o: {
    her?: TrainingHer | null;
    settings?: TrainingSettings;
    day?: TrainingDay;
    onMore?: () => void;
    onBack?: () => void;
  } = {},
) {
  const today = await api.today(false);
  const items = new Map((await api.items()).map((x) => [x.id, x]));
  const queue = [...today.due, ...today.fresh].slice(0, n);
  const onClear = vi.fn();
  render(
    <ArtContext.Provider value={lib}>
      <TrainingSession
        api={api}
        voice={null}
        her={o.her === undefined ? eva() : o.her}
        settings={o.settings ?? settings()}
        club={club}
        time="day"
        queue={queue}
        items={items}
        capped={today.capped}
        said={new Map()}
        day={o.day}
        onClear={onClear}
        onMore={o.onMore ?? (() => undefined)}
        onBack={o.onBack ?? (() => undefined)}
      />
    </ArtContext.Provider>,
  );
  return { queue, items, today, onClear };
}

describe('her photos (docs/02 §10.15)', () => {
  it('the next photo after every 5 right answers, never on a wrong one', async () => {
    const api = await learning();
    const { lib, training } = await photos(4);
    const { queue, items } = await session(api, lib, 8);
    await waitFor(() => expect(training).toContain(topPhoto()));
    const first = topPhoto();
    await answer(items, queue[0]!, true);
    await answer(items, queue[1]!, true);
    await answer(items, queue[2]!, false);
    expect(topPhoto()).toBe(first);
    await answer(items, queue[3]!, true);
    await answer(items, queue[4]!, true);
    // 4 right answers: the same photo.
    expect(topPhoto()).toBe(first);
    await answer(items, queue[5]!, true);
    // The 5th: another one of hers, not seen before, crossfading over the first (no flash).
    await waitFor(() => expect(topPhoto()).not.toBe(first));
    expect(training).toContain(topPhoto());
    expect(document.querySelector('.study-flash')).toBeNull();
    expect(document.querySelector('.study-gauge')).toBeNull();
    // Both seen in her ledger.
    const seen = (await lib.studyPhotos()).filter((p) => p.seen).map((p) => p.hash);
    expect(seen).toEqual(expect.arrayContaining([first, topPhoto()]));
  });

  it('a thin bar of the cards done under 「やめる」 and 「残り n」', async () => {
    const api = await learning();
    const { lib } = await photos(1);
    const { queue, items } = await session(api, lib, 4);
    const bar = await screen.findByRole('progressbar', { name: '進み' });
    expect(bar.getAttribute('aria-valuenow')).toBe('0');
    expect(screen.getByText('残り 4')).toBeTruthy();
    await answer(items, queue[0]!, true);
    expect(bar.getAttribute('aria-valuenow')).toBe('1');
    expect(screen.getByText('残り 3')).toBeTruthy();
  });

  it('no training photo: her costume picture, else her base picture', async () => {
    const api = await learning();
    const { lib } = await photos(0);
    await session(api, lib, 2, { her: eva(true) });
    await waitFor(() => expect(topPhoto()).toBe('COSTUME'));
    cleanup();
    await session(api, lib, 2, { her: eva(false) });
    await waitFor(() => expect(topPhoto()).toBe('BASE'));
  });

  it('a partner who is a player of the club (no content id): her base picture, no photo looked up', async () => {
    const api = await learning();
    const { lib } = await photos(2);
    await session(api, lib, 2, { her: { name: 'Léa', who: who('Léa') } });
    await waitFor(() => expect(topPhoto()).toBe('BASE'));
  });

  it('the 「最小」 display: the place, not her (no photo, no picture of her)', async () => {
    const api = await learning();
    const { lib } = await photos(2);
    await session(api, lib, 2, { settings: settings({ minimal: true }) });
    await screen.findByRole('progressbar', { name: '進み' });
    expect(document.querySelector('.training-place')).not.toBeNull();
    expect(document.querySelector('.study-shot .training-layer')).toBeNull();
    expect(document.querySelector('img.study-photo, .study-photo-art, .study-backdrop')).toBeNull();
  });
});

describe('her photo down to the choices (T24-05, docs/06 §4.15)', () => {
  it('portrait: the frame ends above the answers (as the study), not re-measured once answered; the shade under the word and the clear', async () => {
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
    // A 375×667 screen: the card's top at 440, its choices' top at 520 (as in the study's test).
    let glassTop = 440;
    let answersTop = 520;
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = this.classList.contains('study-glass') ? glassTop : this.classList.contains('learn-answers') ? answersTop : 0;
      return { top, bottom: 667, left: 0, right: 375, width: 375, height: 667 - top, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    try {
      const api = await learning();
      const spy = vi.spyOn(api, 'answer');
      const { lib } = await photos(2);
      const { queue, items } = await session(api, lib, 3);
      const style = () => (document.querySelector('.study-session') as HTMLElement).style;
      // From the choices' top (667 − 520 + 6), not the card's (that would be 233px); the word's part 80px.
      await waitFor(() => expect(style().getPropertyValue('--study-card-space')).toBe('153px'));
      expect(style().getPropertyValue('--study-word-space')).toBe('80px');
      expect(document.querySelector('.study-shade')?.getAttribute('aria-hidden')).toBe('true');
      // A right answer drops the 「わからない」 row: not measured again, her photo stays.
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
      expect(style().getPropertyValue('--study-card-space')).toBe('153px');
      // The clear: the same frame, its panel on the photo's foot over the shade.
      await waitFor(() => expect(screen.getByRole('button', { name: 'やめる' })).toBeTruthy());
      fireEvent.click(screen.getByRole('button', { name: 'やめる' }));
      await screen.findByText('クリア');
      expect(style().getPropertyValue('--study-card-space')).toBe('153px');
      expect(style().getPropertyValue('--study-word-space')).toBe('80px');
      expect(document.querySelector('.study-shade')).not.toBeNull();
    } finally {
      rect.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('every form’s answers are marked as the answers’ part (choices, sounds, le/la, writing, dictation)', async () => {
    const api = await learning();
    const today = await api.today(false);
    const items = await api.items();
    const base = [...today.due, ...today.fresh][0]!;
    const forms = ['RECOG', 'RECALL', 'LISTEN', 'DICTATION', 'SOUND', 'GENDER', 'CONTEXT'] as const;
    for (const mode of forms) {
      const item = items.find((x) => (mode === 'GENDER' ? x.gender : mode === 'CONTEXT' ? x.exampleFr : true))!;
      const card: QueueCard = { ...base, itemId: item.id, mode };
      const { unmount } = render(
        <QuestionView card={card} item={item} pool={items} progress={{ at: 0, of: 1 }} dayPoints={0} voice={voice} time={undefined} autoNext={false} bare compact onPaused={() => undefined} onAnswer={async () => { throw new Error('not answered'); }} onNext={() => undefined} onQuit={() => undefined} />,
      );
      expect(document.querySelectorAll('.learn-answers').length, mode).toBe(1);
      expect(document.querySelector('.learn-answers')!.matches('.learn-choices, .learn-typed'), mode).toBe(true);
      unmount();
    }
  });
});

describe('her voices (the study voices, docs/12 §10.4)', () => {
  async function voiced(fanService: number, minimal = false) {
    const voiceSpy = vi.spyOn(audio, 'voice').mockImplementation(() => undefined);
    const api = await learning();
    const { lib } = await photos(1);
    let n = 10;
    for (const scene of ['start', 'right', 'wrong', 'end', 'toast'])
      await lib.assetImport('voice', `eva_${scene}`, ogg(n++), { now: '2027-01-01' });
    await refreshUserAssets(lib);
    const { queue, items } = await session(api, lib, 2, {
      settings: settings({ fanService, minimal }),
    });
    await answer(items, queue[0]!, true);
    await answer(items, queue[1]!, false);
    await answer(items, queue[1]!, true);
    await screen.findByText('クリア');
    return voiceSpy.mock.calls.map((c) => c[0].key);
  }

  it('fan service 1: start, right, wrong, the end — never the toast', async () => {
    expect(await voiced(1)).toEqual([
      'eva_start',
      'eva_right',
      'eva_wrong',
      'eva_right',
      'eva_end',
    ]);
  });
  it('fan service 0: no voice (her photos still shown)', async () => {
    expect(await voiced(0)).toEqual([]);
    expect(topPhoto()).not.toBe('');
  });
  it('the 「最小」 display: no voice', async () => {
    expect(await voiced(3, true)).toEqual([]);
  });

  it('the small feel of the answers (feel.json training_right, training_wrong)', async () => {
    const api = await learning();
    const { lib } = await photos(1);
    const { queue, items } = await session(api, lib, 2);
    await answer(items, queue[0]!, true);
    await answer(items, queue[1]!, false);
    const felt = feltLog().map((f) => f.event);
    expect(felt).toEqual(expect.arrayContaining(['training_right', 'training_wrong']));
    expect(felt).not.toContain('answer_correct');
  });
});

describe('the end (docs/02 §10.15)', () => {
  it('her clear image in the same frame, 「クリア」 and the line; 「今日はここまで」 first and 「もう少し続ける」', async () => {
    const api = await learning();
    const { lib, clear } = await photos(1, 2);
    const ends = vi.fn();
    const more = vi.fn();
    const { queue, items, onClear } = await session(api, lib, 2, {
      day: { can: true, onEnd: ends },
      onMore: more,
    });
    await answer(items, queue[0]!, true);
    await answer(items, queue[1]!, false);
    await answer(items, queue[1]!, true);
    await screen.findByText('クリア');
    await waitFor(() => expect(clear).toContain(topPhoto()));
    expect(screen.getByRole('region', { name: 'トレーニングのクリア' })).toBeTruthy();
    // 2 of 3 answers right; the points the answers earned.
    expect(document.querySelector('.training-clear-result')?.textContent).toMatch(
      /^正解 2／3 · ＋\d+(\.\d)?$/,
    );
    expect(onClear).toHaveBeenCalledWith(3);
    const end = screen.getByRole('button', { name: '今日はここまで' });
    expect(end.className).toContain('primary');
    expect(document.querySelectorAll('.training-clear .primary')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'もう少し続ける' }));
    expect(more).toHaveBeenCalledTimes(1);
    fireEvent.click(end);
    expect(ends).toHaveBeenCalledTimes(1);
  });

  it('no clear image: a training photo not shown this time; none, her base picture', async () => {
    const api = await learning();
    const { lib, training } = await photos(2);
    const { queue, items } = await session(api, lib, 1);
    await waitFor(() => expect(training).toContain(topPhoto()));
    const first = topPhoto();
    await answer(items, queue[0]!, true);
    await screen.findByText('クリア');
    await waitFor(() => expect(topPhoto()).toBe(training.find((h) => h !== first)));
    cleanup();
    const one = await photos(1);
    const s = await session(api, one.lib, 1);
    await waitFor(() => expect(topPhoto()).toBe(one.training[0]));
    await answer(s.items, s.queue[0]!, true);
    await screen.findByText('クリア');
    await waitFor(() => expect(topPhoto()).toBe('BASE'));
  });

  it('「やめる」 after an answer goes to the clear; before any, straight back', async () => {
    const api = await learning();
    const { lib } = await photos(1);
    const back = vi.fn();
    await session(api, lib, 3, { onBack: back });
    fireEvent.click(await screen.findByRole('button', { name: 'やめる' }));
    expect(back).toHaveBeenCalledTimes(1);
    cleanup();
    const s = await session(api, lib, 3, { onBack: back });
    await answer(s.items, s.queue[0]!, true);
    fireEvent.click(screen.getByRole('button', { name: 'やめる' }));
    await screen.findByText('クリア');
    expect(document.querySelector('.training-clear-result')?.textContent).toMatch(
      /^正解 1／1 · ＋\d+(\.\d)?$/,
    );
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('out of an action slot: the line, and 「もう少し続ける」 the main step', async () => {
    const api = await learning();
    const { lib } = await photos(1);
    const { queue, items } = await session(api, lib, 1, {
      day: { can: false, onEnd: () => undefined },
    });
    await answer(items, queue[0]!, true);
    await screen.findByText('クリア');
    expect(
      screen.getByText('いまは時間が進まないので、勉強しても日付はそのままです。'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: '今日はここまで' })).toBeNull();
    expect(screen.getByRole('button', { name: 'もう少し続ける' }).className).toContain('primary');
  });

  it('the points and the topics are today’s study’s own (the same answer, the same scoring)', async () => {
    const api = await learning();
    const spy = vi.spyOn(api, 'answer');
    const { lib } = await photos(1);
    const before = await api.today(false);
    const topics = await api.topics();
    const { queue, items } = await session(api, lib, 3);
    await answer(items, queue[0]!, true);
    await answer(items, queue[1]!, true);
    await answer(items, queue[2]!, true);
    await screen.findByText('クリア');
    const outcomes = await Promise.all(
      spy.mock.results.map((r) => r.value as Promise<{ earned: number }>),
    );
    const earned = outcomes.reduce((a, o) => a + o.earned, 0);
    expect(earned).toBeGreaterThan(0);
    expect((await api.today(false)).capped).toBe(before.capped + earned);
    expect(document.querySelector('.training-clear-result')?.textContent).toBe(
      `正解 3／3 · ＋${fmt(earned)}`,
    );
    // The same verdicts a normal session sends, and the topics counted the same way.
    expect(spy.mock.calls.map((c) => [c[0], c[1]])).toEqual(
      queue.map((c) => [c.cardId, 'CORRECT']),
    );
    const after = await api.topics();
    expect(after.progress + after.held.length * after.perTopic).toBe(
      topics.progress + topics.held.length * topics.perTopic + 3,
    );
  });
});

describe('on the learning screen (T24-03, T24-04)', () => {
  const partnerData: PartnerData = {
    partner: who('エヴァ'),
    key: 'eva',
    choices: [],
    speakers: [],
    bonusHere: true,
    givenToday: false,
    affinityOn: true,
    lines: { GREET: ['Bonjour'], DONE: ['Bravo'], EXAMPLE: [], EVENT: [] },
    talk: { START: [], CORRECT: [], STREAK: [], WRONG: [], END: [], MILESTONE: [] },
    faces: {},
  };
  const studyData: StudyData = {
    cap: 4,
    minimal: false,
    fanService: 1,
    romance: 1,
    seed: '42',
    date: '2027-01-05',
    characters: [],
    her: {
      key: 'eva',
      name: 'エヴァ',
      who: who('エヴァ'),
      personality: 'HARDWORKER',
      level: 3,
      dating: false,
    },
  };

  it('the training button, the course, the clear, and 「今日はここまで」 ends the study day; today’s affinity once', async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const api = learningApi(store.learning!, clock);
    const { day } = await api.moment();
    await store.learning!.execBatch([
      {
        sql: 'UPDATE learning_profile SET word_bank = 15, word_bank_date = ? WHERE id = 1',
        params: [day],
      },
    ]);
    const session = vi.fn(async () => undefined);
    const partner: PartnerApi = { data: partnerData, club, choose: async () => undefined, session };
    const study: StudyApi = { club, load: async () => studyData };
    const { lib } = await photos(2);
    const ends: boolean[] = [];
    render(
      <ArtContext.Provider value={lib}>
        <Vocabulary
          api={api}
          voice={voice}
          partner={partner}
          study={study}
          time="day"
          day={{ can: true, end: (home) => void ends.push(home) }}
        />
      </ArtContext.Provider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'トレーニング' }, { timeout: 5000 }));
    expect(screen.getByText('トレーニングの相手')).toBeTruthy();
    expect(document.querySelector('.training-name b')?.textContent).toBe('エヴァ');
    expect(screen.getByRole('button', { name: '相手を変える' })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /分のコース/ })[0]!);
    await screen.findByText('être');
    fireEvent.click(
      screen.getAllByRole('button').find((b) => b.textContent?.endsWith('～である'))!,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'やめる' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'やめる' }));
    await screen.findByText('クリア');
    await waitFor(() => expect(session).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole('button', { name: '今日はここまで' }));
    expect(ends).toEqual([true]);
  });

  it('no partner: one line and the pick first', async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const api = learningApi(store.learning!, clock);
    const { partner: _none, key: _k, ...rest } = partnerData;
    const partner: PartnerApi = {
      data: {
        ...rest,
        choices: [
          {
            key: 'eva',
            name: 'エヴァ',
            position: 'QB',
            level: 1,
            onClub: true,
            here: true,
            french: false,
            who: who('エヴァ'),
          },
        ],
      },
      club,
      choose: async () => undefined,
      session: async () => undefined,
    };
    const study: StudyApi = { club, load: async () => studyData };
    render(
      <ArtContext.Provider value={memoryArtLibrary()}>
        <Vocabulary api={api} voice={voice} partner={partner} study={study} />
      </ArtContext.Provider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'トレーニング' }, { timeout: 5000 }));
    expect(
      screen.getByText('トレーニングの相手（学習パートナー）を先に選んでください。'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /分のコース/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '学習パートナーを選ぶ' }));
    expect(await screen.findByRole('dialog', { name: '学習パートナーを選ぶ' })).toBeTruthy();
  });
  const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

  it('T24-04: opens on the training; two big buttons, the pace line, today’s study a link at the very bottom', async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const api = learningApi(store.learning!, clock);
    const partner: PartnerApi = { data: partnerData, club, choose: async () => undefined, session: async () => undefined };
    const study: StudyApi = { club, load: async () => studyData };
    render(
      <ArtContext.Provider value={memoryArtLibrary()}>
        <Vocabulary api={api} voice={voice} partner={partner} study={study} />
      </ArtContext.Provider>,
    );
    await screen.findByText('トレーニングの相手', undefined, { timeout: 5000 });
    expect(pressed('トレーニング')).toBe('true');
    expect(pressed('ふたりきりの勉強会')).toBe('false');
    expect([...document.querySelectorAll('.learn-mode-big')].map((b) => b.textContent)).toEqual(['トレーニング', 'ふたりきりの勉強会']);
    expect(screen.queryByRole('button', { name: 'ふつうの学習' })).toBeNull();
    expect(document.querySelector('.training-start .learn-pace')?.textContent).toMatch(/語/);
    const start = document.querySelector('.training-start')!;
    expect(start.lastElementChild?.className).toBe('learn-normal-link');
    // The link: today's study as before (its goal bar, courses and 「ほかの学び方」); the big button back.
    fireEvent.click(screen.getByRole('button', { name: 'ふつうの学習（カードだけ）' }));
    expect(document.querySelector('.training-start')).toBeNull();
    expect(screen.getByRole('button', { name: 'ほかの学び方' })).toBeTruthy();
    expect(pressed('トレーニング')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'トレーニング' }));
    expect(document.querySelector('.training-start')).toBeTruthy();
  });

  it('T24-04: the study closed (fan service 0): its line in the second place, the training chosen', async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const api = learningApi(store.learning!, clock);
    const partner: PartnerApi = { data: partnerData, club, choose: async () => undefined, session: async () => undefined };
    const study: StudyApi = { club, load: async () => ({ ...studyData, cap: 0, fanService: 0 }) };
    render(
      <ArtContext.Provider value={memoryArtLibrary()}>
        <Vocabulary api={api} voice={voice} partner={partner} study={study} />
      </ArtContext.Provider>,
    );
    await screen.findByText('設定のファンサービスを1以上にすると使えます', undefined, { timeout: 5000 });
    expect(pressed('トレーニング')).toBe('true');
    expect(screen.queryByRole('button', { name: 'ふたりきりの勉強会' })).toBeNull();
    expect(screen.getByRole('button', { name: 'ふつうの学習（カードだけ）' })).toBeTruthy();
  });

  it('T24-04: the first hour without a partner: the main met in the prologue becomes hers, one line, 3 minutes first', async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const api = learningApi(store.learning!, clock);
    const { partner: _none, key: _k, ...none } = partnerData;
    const chosen: (string | null)[] = [];
    const study: StudyApi = { club, load: async () => studyData };
    function Host() {
      const [data, setData] = useState<PartnerData>(none);
      const partner: PartnerApi = {
        data,
        club,
        choose: async (k) => {
          chosen.push(k);
          setData(partnerData);
        },
        session: async () => undefined,
      };
      return <Vocabulary api={api} voice={voice} partner={partner} study={study} firstStudy firstPartner="eva" />;
    }
    render(
      <ArtContext.Provider value={memoryArtLibrary()}>
        <Host />
      </ArtContext.Provider>,
    );
    await screen.findByText('プロローグで会ったエヴァを、トレーニングの相手にしました。', undefined, { timeout: 5000 });
    expect(chosen).toEqual(['eva']);
    expect(pressed('トレーニング')).toBe('true');
    expect(document.querySelector('.training-name b')?.textContent).toBe('エヴァ');
    expect(document.querySelector('.training-start .learn-course.recommended .learn-course-min')?.textContent).toBe('3分');
  });

  it('T24-04: no first partner asked outside the first hour, nor when she has one', async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const api = learningApi(store.learning!, clock);
    const chosen: (string | null)[] = [];
    const choose = async (k: string | null) => void chosen.push(k);
    const { partner: _none, key: _k, ...none } = partnerData;
    const study: StudyApi = { club, load: async () => studyData };
    const { unmount } = render(
      <ArtContext.Provider value={memoryArtLibrary()}>
        <Vocabulary api={api} voice={voice} partner={{ data: none, club, choose, session: async () => undefined }} study={study} firstPartner="eva" />
      </ArtContext.Provider>,
    );
    await screen.findByText('トレーニングの相手（学習パートナー）を先に選んでください。', undefined, { timeout: 5000 });
    unmount();
    render(
      <ArtContext.Provider value={memoryArtLibrary()}>
        <Vocabulary api={api} voice={voice} partner={{ data: partnerData, club, choose, session: async () => undefined }} study={study} firstStudy firstPartner="mio" />
      </ArtContext.Provider>,
    );
    await screen.findByText('トレーニングの相手', undefined, { timeout: 5000 });
    expect(chosen).toEqual([]);
    expect(screen.queryByText(/プロローグで会った/)).toBeNull();
  });
});
