/** T15-06: the Paris deck, the map and the locked outing spots (docs/02 §10.12 の4, docs/06 §4.15). */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { enabledItems, todaysCards } from '@etoile/persistence';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { learningApi } from './api.ts';
import { learningNumbers } from './setup.ts';
import { PARIS_WORDS, parisMapOf, wordsOfSpot } from './paris.ts';
import { ParisMap } from './ParisMap.tsx';
import { OutingScreen } from '../stage/OutingScreen.tsx';
import { QuickStudy } from './Topics.tsx';

afterEach(cleanup);
const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const clock = () => new Date('2027-01-05T09:00:00.000Z');
const learnedSql = (ids: readonly string[]) => ({
  sql: `UPDATE vocab_cards SET state = 2, stability = 5 WHERE mode = 'RECOG' AND item_id IN (${ids.map(() => '?').join(', ')})`,
  params: [...ids],
});

describe('the Paris deck and map (T15-06)', () => {
  it('installed with the core; its words come in among the new cards; half a district learned opens it; the four first are open', async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const db = store.learning!;
    const api = learningApi(db, clock);
    let map = await api.parisMap();
    expect((await enabledItems(db)).length).toBe(6000 + PARIS_WORDS.length);
    expect(PARIS_WORDS.length).toBeGreaterThanOrEqual(150);
    // The first new cards of a day include the Paris deck's first word (its rank among the core's).
    const q = await todaysCards(db, clock().toISOString(), '2027-01-05', learningNumbers);
    expect(q.fresh.map((c) => c.itemId)).toContain('pa-0001');
    expect(map.filter((d) => d.open).map((d) => d.id).sort()).toEqual(['cafe', 'food_stall', 'gym', 'shopping']);
    const museum = map.find((d) => d.id === 'museum')!;
    expect(museum).toMatchObject({ open: false, learned: 0, need: 5, left: 5 });
    // Four learned: still closed, one left; the fifth opens it. Other decks' words do not count.
    await db.execBatch([learnedSql([...museum.words.slice(0, 4), 'a1-0001'])]);
    expect((await api.parisMap()).find((d) => d.id === 'museum')).toMatchObject({ open: false, learned: 4, left: 1 });
    await db.execBatch([learnedSql(museum.words.slice(4, 5))]);
    map = await api.parisMap();
    expect(map.find((d) => d.id === 'museum')).toMatchObject({ open: true, left: 0, initial: false });
    expect(map.find((d) => d.id === 'museum')!.list.filter((w) => w.learned)).toHaveLength(5);
  });

  it("a locked scene's practice: the place's words already met first, then the last right ones", async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const db = store.learning!;
    const api = learningApi(db, clock);
    await api.parisMap();
    const cruise = wordsOfSpot('cruise');
    // A core word answered right, and two cruise words met (one never met stays out).
    await db.execBatch([
      { sql: "UPDATE vocab_cards SET state = 2, stability = 1, last_review = '2027-01-04T09:00:00.000Z' WHERE mode = 'RECOG' AND item_id IN (?, ?)", params: [cruise[0]!, cruise[1]!] },
    ]);
    const [c] = await db.query("SELECT card_id FROM vocab_cards WHERE item_id = 'a1-0002' AND mode = 'RECOG'");
    await api.answer(Number(c!['card_id']), 'CORRECT', 1000);
    const got = (await api.practice(3, 'cruise')).map((c) => c.itemId);
    expect(got.slice(0, 2).sort()).toEqual([cruise[0], cruise[1]].sort());
    expect(got).not.toContain(cruise[2]);
    expect(got[2]).toBe('a1-0002');
  });

  it('the map: a light and a row for each district; a locked one says how many words are left; its sheet lists the words', async () => {
    const map = parisMapOf(new Set(wordsOfSpot('museum').slice(0, 2)));
    const load = vi.fn(async () => map);
    const { container } = render(<ParisMap load={load} />);
    await screen.findByText(/いま 4\/16 か所が灯っています/);
    expect(container.querySelectorAll('.paris-spot')).toHaveLength(16);
    expect(container.querySelectorAll('.paris-spot.lit')).toHaveLength(4);
    const rows = screen.getAllByRole('button').filter((b) => b.classList.contains('paris-row'));
    expect(rows).toHaveLength(16);
    const museumRow = rows.find((r) => r.textContent?.includes('オルセー美術館'))!;
    expect(museumRow.textContent).toContain('あと 3 語で開く');
    expect(museumRow.textContent).toContain('2/10語');
    fireEvent.click(museumRow);
    const sheet = screen.getByRole('dialog', { name: 'オルセー美術館' });
    expect(within(sheet).getByText(/あと 3 語覚えると開きます/)).toBeTruthy();
    expect(within(sheet).getAllByText('（覚えた）')).toHaveLength(2);
    expect(within(sheet).getAllByRole('listitem')).toHaveLength(10);
  });

  it('the outing: a locked spot shows its lock and opens the map on it; 「地図で見る」; open spots go as before', () => {
    const onGo = vi.fn();
    const onMap = vi.fn();
    const outing = {
      partners: [{ playerId: 'P40', name: 'Dana Kim', position: 'CB', level: 1, unique: false, portrait: { seed: 40, appearance: {} as never } }],
      spots: [
        { id: 'cafe', name: 'テラスのカフェ', location: 'cafe' },
        { id: 'museum', name: 'オルセー美術館', location: 'museum' },
      ],
    };
    render(<OutingScreen outing={outing} club={{ colors: { primary: '#123456', secondary: '#abcdef' } }} time="day" busy={false} romance={1} onGo={onGo} onClose={() => {}} locked={new Map([['museum', 3]])} onMap={onMap} />);
    fireEvent.click(screen.getByRole('button', { name: /Dana Kim/ }));
    const locked = screen.getByRole('button', { name: 'オルセー美術館は、まだ開いていません。パリの街デッキの語をあと 3 語覚えると開きます' });
    expect(locked.textContent).toContain('あと3語'); // the short tag on the card (T16-03)
    fireEvent.click(locked);
    expect(onMap).toHaveBeenLastCalledWith('museum');
    expect(onGo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '地図で見る' }));
    expect(onMap).toHaveBeenLastCalledWith();
    fireEvent.click(screen.getByRole('button', { name: 'Dana Kimとテラスのカフェへ' }));
    expect(onGo).toHaveBeenCalledWith('P40', 'cafe');
  });

  it("the locked scene's short study asks the practice for its place", async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const real = learningApi(store.learning!, clock);
    const none = { ...real, today: async (a: boolean) => ({ ...(await real.today(a)), due: [], fresh: [] }) };
    const practice = vi.fn(async () => []);
    const onDone = vi.fn();
    render(<QuickStudy api={{ ...none, practice }} voice={{ available: async () => false, speak: async () => undefined }} goal={{ kind: 'ANSWERS', count: 3 }} title="場面を開く" spot="cruise" onDone={onDone} />);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(true));
    expect(practice).toHaveBeenCalledWith(3, 'cruise');
  });
});
