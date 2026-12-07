/** T15-02: topics on screen, the sheet 「あと n 問」, the short study, the actions that need them (ADR-021, docs/06 §4.21). */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Topic, TopicState } from '@etoile/persistence';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { learningApi } from './api.ts';
import { QuickStudy, TOPIC_COSTS, TopicCount, TopicPicker, TopicShortSheet, type TopicGate } from './Topics.tsx';
import { PlayerDetail } from '../players/PlayerDetail.tsx';
import { OutingScreen } from '../stage/OutingScreen.tsx';
import type { RosterPlayer } from '../ipc/protocol.ts';

afterEach(cleanup);

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const clock = () => new Date('2027-01-05T09:00:00.000Z');
const topic = (topicId: number): Topic => ({ topicId, earnedAt: '2027-01-05T09:00:00.000Z', genre: null, words: [] }) as unknown as Topic;
const state = (held: number, progress: number): TopicState => ({ held: Array.from({ length: held }, (_, i) => topic(i + 1)), progress, perTopic: 10, cap: 6 });

describe('topics on screen (T15-02)', () => {
  it('the count and the way to the next; at the cap, the bar is full', () => {
    const { container } = render(<TopicCount topics={state(2, 7)} />);
    expect(screen.getByRole('img', { name: '話題 2（次の話題まであと 3 問）' })).toBeTruthy();
    expect((container.querySelector('.topic-bar > span') as HTMLElement).style.width).toBe('70%');
    cleanup();
    render(<TopicCount topics={state(6, 0)} />);
    expect(screen.getByRole('img', { name: '話題 6（上限）' })).toBeTruthy();
  });

  it('the costs come from relationship.json: talk 1, coaching 1, outing 2, venue 3', () => {
    expect(TOPIC_COSTS).toEqual({ TALK: 1, COACHING: 1, OUTING: 2, VENUE: 3 });
  });

  it('the sheet: study now, five new cards, or tomorrow', () => {
    const onStudy = vi.fn();
    const onAddNew = vi.fn();
    render(<TopicShortSheet toGo={4} way="STUDY" onStudy={onStudy} onAddNew={onAddNew} onClose={() => {}} />);
    expect(screen.getByText('あと 4 問で行けます')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /今すぐ学習する（4 問）/ }));
    expect(onStudy).toHaveBeenCalled();
    cleanup();
    render(<TopicShortSheet toGo={4} way="ADD_NEW" onStudy={onStudy} onAddNew={onAddNew} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /今日の新しいカードを5枚足す/ }));
    expect(onAddNew).toHaveBeenCalled();
    cleanup();
    render(<TopicShortSheet toGo={4} way="TOMORROW" onStudy={onStudy} onAddNew={onAddNew} onClose={() => {}} />);
    expect(screen.getByText('明日また話題が増えます。')).toBeTruthy();
  });

  it("the short study: today's cards until n graded right answers, recorded as any (the progress toward a topic grows)", async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const api = learningApi(store.learning!, clock);
    const onDone = vi.fn();
    render(<QuickStudy api={api} voice={{ available: async () => false, speak: async () => undefined }} goal={{ kind: 'RIGHT', count: 2 }} title="話題を集める" onDone={onDone} />);
    for (let i = 0; i < 2; i++) {
      await screen.findByText(/あと [12] 問/, undefined, { timeout: 5000 });
      const shown = document.querySelector('.learn-word')?.textContent ?? '';
      const items = await api.items();
      const item = items.find((x) => x.lemma === shown) ?? items.find((x) => x.meanings.includes(shown));
      const right = item ? (item.lemma === shown ? item.meanings : [item.lemma]) : [];
      const choice = screen.getAllByRole('button').find((b) => b.querySelector('.learn-key') && right.some((m) => b.textContent?.endsWith(m)));
      fireEvent.click(choice!);
      await screen.findByText('✔ 正解');
      fireEvent.click(screen.getByRole('button', { name: /次へ/ }));
    }
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(true));
    expect((await api.topics()).progress).toBe(2);
  });
});

describe('the actions need topics (T15-02)', () => {
  it("the player's page: the count in the heading, the talk's cost; short, the talk asks the gate first", () => {
    const need = vi.fn();
    const onTalk = vi.fn();
    const gate: TopicGate = { state: state(0, 3), need };
    const p = { id: 'P1', name: 'ソフィー', position: 'WR', ovr: 70, ovrRank: 'B', age: 24, stars: 3, archetype: 'X', attrs: [], stats: [], abilities: [], growth: { candidates: [], knacks: [], knackChoices: [], lines: [] }, portrait: { seed: 1, appearance: null } } as unknown as RosterPlayer;
    render(<PlayerDetail p={p} club={{ abbr: 'PAR', name: 'Paris', colors: { primary: '#123456', secondary: '#ffffff' } }} onBack={() => {}} onTalk={onTalk} topics={gate} />);
    expect(screen.getByRole('img', { name: /話題 0/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /話しかける.*話題 1/ }));
    expect(need).toHaveBeenCalledWith('TALK', onTalk);
    expect(onTalk).not.toHaveBeenCalled();
  });

  it('an invitation on the outing screen is passed on as given (the stage asks for its 3 topics)', () => {
    const onVenue = vi.fn();
    render(
      <OutingScreen
        outing={{ partners: [], spots: [] }}
        club={{ colors: { primary: '#123456', secondary: '#ffffff' } }}
        time="night"
        busy={false}
        romance={2}
        invites={[{ id: 'nightpool', name: 'ナイトプール', tier: 2, location: 'night_pool', present: [{ playerId: 'P1', name: 'サニー', portrait: { seed: 1, appearance: null }, invites: true } as never] }]}
        onGo={() => {}}
        onVenue={onVenue}
        onClose={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'サニーとナイトプールへ行く' }));
    expect(onVenue).toHaveBeenCalledWith('nightpool', 'P1');
  });
});

describe('letters (T15-03)', () => {
  it('「手紙 n 通」 opens the list; each is read with the answers; none, nothing shown', async () => {
    const { LettersBar } = await import('./Letters.tsx');
    const onOpen = vi.fn();
    const { container } = render(<LettersBar letters={[]} onOpen={onOpen} />);
    expect(container.textContent).toBe('');
    cleanup();
    render(<LettersBar letters={[{ id: 4, title: '雨の日の約束', date: '2027-09-13' }, { id: 2, title: 'チームの夕食', date: '2027-09-10' }]} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: /手紙 2 通/ }));
    expect(screen.getByText('手紙で読んだ場面は、効果が1段小さくなります')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /読む（カード3枚に答えて開く）/ })[1]!);
    expect(onOpen).toHaveBeenCalledWith(2);
  });

  it('the scene\'s answers on a day with no card left: a practice of the last right words; with none, it opens at once', async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const real = learningApi(store.learning!, clock);
    const none = { ...real, today: async (a: boolean) => ({ ...(await real.today(a)), due: [], fresh: [] }) };
    const onDone = vi.fn();
    render(<QuickStudy api={{ ...none, practice: async () => [] }} voice={{ available: async () => false, speak: async () => undefined }} goal={{ kind: 'ANSWERS', count: 3 }} title="場面を開く" onDone={onDone} />);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(true));
    cleanup();
    const practice = vi.fn(async (n: number) => (await real.today(false)).fresh.slice(0, n));
    const done2 = vi.fn();
    render(<QuickStudy api={{ ...none, practice }} voice={{ available: async () => false, speak: async () => undefined }} goal={{ kind: 'ANSWERS', count: 3 }} title="場面を開く" onDone={done2} />);
    await screen.findByText(/あと 3 問/, undefined, { timeout: 5000 });
    expect(practice).toHaveBeenCalledWith(3);
  });
});

describe("topics' genres (T15-08)", () => {
  const topic = (topicId: number, genre: string | null, words: string[]): Topic => ({ topicId, earnedAt: '2027-01-05', genre, words });
  it('the count shows the genres held; the picker puts her liked genres first, marked, and uses the one picked', () => {
    const held = [topic(1, 'work', ['w1']), topic(2, 'food', ['f1', 'f2']), topic(3, null, [])];
    const { container } = render(<TopicCount topics={{ held, progress: 0, perTopic: 10, cap: 6 }} />);
    expect(container.querySelector('.topic-genres')?.textContent).toBe('💼🍽');
    cleanup();
    const picked: number[] = [];
    render(<TopicPicker held={held} likes={['food', 'nature']} lemmas={new Map([['f1', 'pain'], ['f2', 'fromage'], ['w1', 'bureau']])} onPick={(id) => picked.push(id)} onClose={() => undefined} />);
    const rows = screen.getAllByRole('button').filter((b) => b.classList.contains('topic-pick-row'));
    expect(rows[0]!.textContent).toContain('食');
    expect(rows[0]!.textContent).toContain('★ 好きな話題');
    expect(rows[0]!.textContent).toContain('pain · fromage');
    expect(rows[1]!.textContent).toContain('仕事');
    expect(rows[1]!.classList.contains('liked')).toBe(false);
    expect(screen.getByText(/好きな話題：食・自然/)).toBeTruthy();
    fireEvent.click(rows[1]!);
    expect(picked).toEqual([1]);
  });
});
