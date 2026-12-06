/** T12-08: a collab ticket on the learning screen — the bar, three cards turned over, one becomes a request. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { learningApi } from './api.ts';
import { Vocabulary, type Voice } from './Vocabulary.tsx';
import type { CollabCardsApi } from './Collab.tsx';
import type { CollabCard } from '../worker/collab.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const clock = () => new Date('2027-01-05T09:00:00.000Z');
afterEach(cleanup);
const silent: Voice = { available: async () => false, speak: async () => undefined };

const card = (guest: string, guestName: string, rarity: 'R' | 'SR' | 'SSR', scene: string, sceneTitle: string): CollabCard => ({
  partner: 'chloe', guest, relations: [], rarity, scene, place: 'CAFE', season: 'ANY', costume: 'CASUAL', pose: 'SELFIE', framing: 'MEDIUM',
  partnerName: 'クロエ', guestName, sceneTitle, placeJa: 'カフェ', seasonJa: '', costumeJa: '私服', poseJa: '自撮り', framingJa: '腰から上',
});

describe('collab tickets (T12-08)', () => {
  it('the bar to the next ticket; a ticket shows three cards, turned over, one chosen becomes a request', async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    const api = learningApi(store.learning!, clock);
    await api.today(false);
    await store.learning!.execBatch([
      { sql: 'UPDATE collab_progress SET points = 120 WHERE id = 1' },
      { sql: "INSERT INTO collab_tickets (partner_character_key, earned_at, local_date) VALUES ('chloe', '2027-01-04T10:00:00Z', '2027-01-04')" },
    ]);
    const asked: string[] = [];
    const cardsApi: CollabCardsApi = {
      cards: async (partner, seed) => {
        asked.push(`${partner}|${seed}`);
        return { fanService: 1, cards: [card('eva', 'エヴァ', 'R', 'CAFE_STUDY', 'カフェで単語帳'), card('sophie', 'ソフィー', 'SR', 'PARK_DAY', '遊園地の一日'), card('mio', 'ミオ', 'SSR', 'CHAMPIONS', '優勝の紙吹雪')] };
      },
    };
    render(<Vocabulary api={api} voice={silent} collab={cardsApi} />);
    await screen.findByText('コラボ依頼券 1枚');
    expect(screen.getByText('次の券まであと 180 ポイント')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '依頼券を使う' }));
    const dialog = await screen.findByRole('dialog', { name: 'コラボ依頼券' });
    await within(dialog).findAllByRole('button', { name: '裏返しのカード' });
    expect(asked).toEqual(['chloe|ticket:1']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'めくる' }));
    const ssr = within(dialog).getByRole('button', { name: 'SSR：クロエ × ミオ「優勝の紙吹雪」' });
    fireEvent.click(ssr);
    fireEvent.click(within(dialog).getByRole('button', { name: 'この案で依頼書を作る' }));
    await screen.findByText('依頼書を作りました');
    await waitFor(() => expect(screen.queryByText('コラボ依頼券 1枚')).toBeNull());
    const v = await api.collab();
    expect(v.tickets).toHaveLength(0);
    expect(v.requests.map((r) => [r.partner, r.guest, r.scene, r.rarity, r.fanService])).toEqual([['chloe', 'mio', 'CHAMPIONS', 'SSR', 1]]);
  });
});
