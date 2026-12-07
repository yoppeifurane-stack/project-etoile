/** T15-07: the pair word book and 「〇〇がこう言った」 after a card (docs/02 §10.12 の5, docs/06 §4.21). */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { learningApi } from './api.ts';
import { PairWordBook } from './PairWords.tsx';
import { Feedback } from './Card.tsx';

afterEach(cleanup);
const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
let at = Date.parse('2027-01-05T09:00:00.000Z');
const clock = () => new Date((at += 60_000));

describe('the pair word book (T15-07)', () => {
  it("a message's lemmas and a scene's word are kept by her key; the book lists them, newest first; the latest speaker's line", async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const api = learningApi(store.learning!, clock);
    const [lumiere] = await api.itemsOfLemmas(['lumière:lumières', 'nope']);
    expect(lumiere?.lemma).toBe('lumière');
    expect(await api.itemsOfLemmas(['nope'])).toEqual([]);
    const [first] = await api.itemsOf(['a1-0001', 'zz-9999']);
    expect(first?.id).toBe('a1-0001');
    await api.recordPairWords('sophie', 'ソフィー', [{ itemId: lumiere!.id, line: 'Regarde les lumières !', sceneTitle: '夜景のメッセージ' }]);
    await api.recordPairWords('sophie', 'ソフィー', [{ itemId: first!.id, line: `『${first!.lemma}』ね。`, sceneTitle: 'カフェで' }]);
    const book = await api.pairWords('sophie');
    expect(book.map((w) => w.itemId)).toEqual([first!.id, lumiere!.id]);
    render(<PairWordBook load={() => api.pairWords('sophie')} />);
    await waitFor(() => expect(screen.getByText('2語')).toBeTruthy());
    expect(screen.getByText('「夜景のメッセージ」で')).toBeTruthy();
    expect(screen.getByText('Regarde les lumières !')).toBeTruthy();
    await api.recordPairWords('nico', 'ニコ', [{ itemId: lumiere!.id, line: 'Les lumières de Paris…', sceneTitle: '散歩' }]);
    expect((await api.pairLines()).get(lumiere!.id)).toMatchObject({ speaker: 'ニコ', characterKey: 'nico' });
    cleanup();
    render(<PairWordBook load={() => api.pairWords('mio')} />);
    await waitFor(() => expect(screen.getByText(/まだありません/)).toBeTruthy());
  });

  it('after a card: her line instead of the example when she said the word', () => {
    const item = {
      id: 'a1-0001', deckId: 'core_a1', lemma: 'ballon', pos: 'n', gender: 'm', meanings: ['ボール'],
      exampleFr: 'Le ballon est rond.', exampleJa: 'ボールは丸い。', exampleForm: 'ballon',
    } as never;
    render(<Feedback item={item} verdict="CORRECT" outcome={null} say={null} said={{ speaker: 'ソフィー', line: '『ballon』ね。' }} />);
    expect(screen.getByText('ソフィーがこう言った：')).toBeTruthy();
    expect(screen.getByText('『ballon』ね。')).toBeTruthy();
    expect(screen.queryByText('Le ballon est rond.')).toBeNull();
    cleanup();
    render(<Feedback item={item} verdict="CORRECT" outcome={null} say={null} />);
    expect(screen.getByText('Le ballon est rond.')).toBeTruthy();
  });
});
