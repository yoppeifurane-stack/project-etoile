/** T12-08: a collab ticket on the learning screen — the bar, three cards turned over, one becomes a request. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { learningApi } from './api.ts';
import { Vocabulary, type Voice } from './Vocabulary.tsx';
import { CollabTodayView, TODAY_LINES, type CollabCardsApi } from './Collab.tsx';
import { loadHomeCollab, refreshHomeCollab } from '../home/background.ts';
import { AlbumCollab, type AlbumCollabApi } from '../album/AlbumCollab.tsx';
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
    expect(screen.queryByRole('list', { name: '割り当ての確認' })).toBeNull();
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
    await waitFor(() => expect((within(sheet).getByRole('button', { name: 'プロンプトをコピー' }) as HTMLButtonElement).disabled).toBe(false));
    // The full prompt in a sheet of its own (T12-11: paged, nothing scrolls on a phone).
    fireEvent.click(within(sheet).getByRole('button', { name: 'プロンプト（英語）' }));
    const prompt = await screen.findByRole('dialog', { name: 'プロンプト（英語）' });
    expect(within(prompt).getByText('PROMPT chloe mio')).toBeTruthy();
    fireEvent.click(within(prompt).getByRole('button', { name: '閉じる' }));
    expect(screen.queryByRole('dialog', { name: 'プロンプト（英語）' })).toBeNull();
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

    // T12-10: the goal met, today's picture is the one with the partner in it — once, then kept.
    expect(await api.todayArt()).toBeNull();
    const picked = await api.pickToday('mio', TODAY_LINES);
    expect([picked?.request.requestId, picked?.fresh]).toEqual([1, true]);
    expect((await api.pickToday('mio', TODAY_LINES))?.fresh).toBe(false);
    const home = await refreshHomeCollab(api, (h) => `/collab/${h}`);
    expect(home.today?.requestId).toBe(1);
    expect(home.favorite).toBeUndefined();
    await api.setFavorite(1);
    expect((await loadHomeCollab(api, (h) => h)).favorite?.requestId).toBe(1);
    cleanup();
    // The learning screen again: today's picture behind it and a button to see it big, with her line.
    render(<Vocabulary api={api} voice={silent} collab={cardsApi} />);
    fireEvent.click(await screen.findByRole('button', { name: '今日の1枚' }));
    const today = await screen.findByRole('dialog', { name: '今日の1枚' });
    expect(within(today).getByRole('img', { name: 'クロエとミオのコラボの絵' })).toBeTruthy();
    expect(within(today).getByText('クロエ')).toBeTruthy();
    fireEvent.click(within(today).getByRole('button', { name: '閉じる' }));
    expect(screen.queryByRole('dialog', { name: '今日の1枚' })).toBeNull();
  });
});

describe("today's picture's line (T12-10)", () => {
  it('names the other one in the picture', () => {
    render(<CollabTodayView url="/x.png" card={card('mio', 'ミオ', 'SSR', 'CHAMPIONS', '優勝の紙吹雪')} partner="mio" line={1} onClose={() => undefined} />);
    expect(screen.getByText('ミオ')).toBeTruthy();
    expect(screen.getByText(/クロエとの1枚/)).toBeTruthy();
  });
});

describe("the album's collab pictures (T12-10)", () => {
  it('both names, the scene, the rarity; full screen; fixed as the home background and back', async () => {
    let fav: number | null = null;
    const req = (id: number) => ({
      requestId: id, ticketId: id, partner: 'chloe', guest: 'eva', scene: 'CAFE_STUDY', costume: 'CASUAL', pose: 'SELFIE', framing: 'MEDIUM',
      rarity: 'SR' as const, fanService: 1, prompt: '', createdAt: '', artHash: 'a'.repeat(64), importedAt: '', favorite: fav === id,
    });
    const albumApi: AlbumCollabApi = {
      list: async () => [{ request: req(5), card: card('eva', 'エヴァ', 'SR', 'CAFE_STUDY', 'カフェで単語帳'), url: '/collab/a.png' }],
      setFavorite: async (id) => void (fav = id),
    };
    render(<AlbumCollab api={albumApi} />);
    expect(await screen.findByText('カフェで単語帳')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ホームの背景にする' }));
    await screen.findByRole('button', { name: '固定をやめる（今日の1枚だけ）' });
    expect(fav).toBe(5);
    fireEvent.click(screen.getByRole('button', { name: '固定をやめる（今日の1枚だけ）' }));
    await screen.findByRole('button', { name: 'ホームの背景にする' });
    expect(fav).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'クロエとエヴァ「カフェで単語帳」を全画面で見る' }));
    expect(document.querySelector('.image-viewer-img')?.getAttribute('src')).toBe('/collab/a.png');
  });
});
