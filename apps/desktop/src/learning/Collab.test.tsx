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
import { CollabArtContext, collabIdOf } from './CollabSheet.tsx';
import { BulkAdd } from '../players/BulkAdd.tsx';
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

/** A made-up PNG header: the in-memory library reads the header only. */
function png(w: number, h: number): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => [...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]), ...chunk('IDAT', [0])]);
}

describe('collab file names (T12-09)', () => {
  it('collab_<id>.png (or jpg, webp) names a request', () => {
    expect(collabIdOf('collab_12.png')).toBe(12);
    expect(collabIdOf('COLLAB_3.JPG')).toBe(3);
    expect(collabIdOf('collab_7.webp')).toBe(7);
    expect(collabIdOf('collab_x.png')).toBeNull();
    expect(collabIdOf('eva_collab_1.png')).toBeNull();
  });
});

describe('the bulk add takes a collab picture into its request (T12-09)', () => {
  it('collab_<id>.png goes to the request; an unknown id is reported', async () => {
    const got: [number, string][] = [];
    const record = async (id: number, hash: string) => (id === 4 ? (got.push([id, hash]), true) : false);
    render(
      <CollabArtContext.Provider value={record}>
        <BulkAdd busy={false} now={() => '2027-01-05T09:00:00Z'} run={(f) => f()} onSave={async () => undefined} />
      </CollabArtContext.Provider>,
    );
    fireEvent.change(screen.getByLabelText('画像を選ぶ（複数可）'), {
      target: { files: [new File([png(768, 1024) as Uint8Array<ArrayBuffer>], 'collab_4.png'), new File([png(768, 1024) as Uint8Array<ArrayBuffer>], 'collab_9.png')] },
    });
    await screen.findByText(/コラボの絵 1枚を依頼書に入れました。/);
    expect(screen.getByText(/collab_9\.png：その番号の依頼書がありません。/)).toBeTruthy();
    expect(got.map((g) => g[0])).toEqual([4]);
    expect(screen.queryByRole('table')).toBeNull();
  });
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
      sheet: async (r) => ({ card: card(r.guest, 'ミオ', r.rarity, r.scene, '優勝の紙吹雪'), prompt: `PROMPT ${r.partner} ${r.guest}` }),
      labels: async (rows) => rows.map((r) => card(r.guest, 'ミオ', r.rarity, r.scene, '優勝の紙吹雪')),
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
    // The new request's sheet opens (T12-09): no base pictures yet, the prompt can still be copied.
    const sheet = await screen.findByRole('dialog', { name: 'コラボ依頼書' });
    expect(within(sheet).getByText('クロエ × ミオ「優勝の紙吹雪」')).toBeTruthy();
    expect(within(sheet).getAllByText('基本絵がまだありません')).toHaveLength(2);
    expect((within(sheet).getByRole('button', { name: '参考画像を書き出す' }) as HTMLButtonElement).disabled).toBe(true);
    await within(sheet).findByText('PROMPT chloe mio');
    expect((within(sheet).getByRole('button', { name: 'プロンプトをコピー' }) as HTMLButtonElement).disabled).toBe(false);
    expect(within(sheet).getByText(/collab_1\.png/)).toBeTruthy();
    const input = within(sheet).getByLabelText('画像を取り込む') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([png(768, 1024) as Uint8Array<ArrayBuffer>], 'IMG_0001.PNG')] } });
    await within(sheet).findByText('絵を取り込みました');
    expect(within(sheet).getByRole('img', { name: '完成したコラボの絵' })).toBeTruthy();
    expect((await api.collab()).requests[0]!.artHash).toMatch(/^[0-9a-f]{64}$/);
    expect((await api.collab()).requests[0]!.prompt).toBe('PROMPT chloe mio');
    fireEvent.click(within(sheet).getByRole('button', { name: '閉じる' }));
    const v = await api.collab();
    expect(v.tickets).toHaveLength(0);
    expect(v.requests.map((r) => [r.partner, r.guest, r.scene, r.rarity, r.fanService])).toEqual([['chloe', 'mio', 'CHAMPIONS', 'SSR', 1]]);
  });
});
