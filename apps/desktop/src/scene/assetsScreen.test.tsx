/** The 「素材」 screen (AS-13b, docs/12 §10.3): the grid, a cell's pictures, adding, taking off, bulk add. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ArtContext, memoryArtLibrary, type ArtLibrary } from '../art/library.ts';
import { AssetsScreen } from './AssetsScreen.tsx';
import { SceneCharactersContext } from '../album/ScenePhotos.tsx';
import { bgKey, keyState, PLACE_GROUPS, readBulk, requiredCount, rowKeys } from './assetLibrary.ts';
import { director } from './director.ts';
import { EMPTY_MANIFEST, type Manifest } from '@etoile/assets';

afterEach(() => {
  cleanup();
  director.setUserAssets([], () => '');
});

/** A dummy PNG header of the size given (no user picture, rule 10). */
function png(w: number, h: number): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => [...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]), ...chunk('IDAT', [0])]);
}
const file = (name: string, bytes: Uint8Array, type = 'image/png') => new File([bytes as Uint8Array<ArrayBuffer>], name, { type });

function show(lib: ArtLibrary = memoryArtLibrary()) {
  const onBack = vi.fn();
  const onStatus = vi.fn();
  render(
    <ArtContext.Provider value={lib}>
      <AssetsScreen onBack={onBack} onStatus={onStatus} />
    </ArtContext.Provider>,
  );
  return { lib, onBack, onStatus };
}

describe('the assets screen rules (AS-13b)', () => {
  it('every place of the vocabulary is on one page; keys, states, rows and the count', () => {
    const all = PLACE_GROUPS.flatMap((g) => [...g.places]).sort();
    expect(all).toEqual([...director.provider.vocabulary.bg.locations].sort());
    expect(bgKey('cafe', 'day', 'clear')).toBe('cafe_day');
    expect(bgKey('cafe', 'night', 'rain')).toBe('cafe_night_rain');
    const m: Manifest = { ...EMPTY_MANIFEST, bg: { a_day: [{ file: 'x', bytes: 1 }], b_day: [{ file: 'y', bytes: 1, source: 'user' }, { file: 'x', bytes: 1 }] } };
    expect([keyState(m, 'bg', 'a_day'), keyState(m, 'bg', 'b_day'), keyState(m, 'bg', 'c_day')]).toEqual(['app', 'user', 'none']);
    const p = director.provider;
    expect(rowKeys('jingle', p.vocabulary, p.scenes)).toContain('touchdown');
    expect(rowKeys('bgm', p.vocabulary, p.scenes)[0]).toBe('home_bright');
    const c = requiredCount(EMPTY_MANIFEST, p.vocabulary, p.scenes);
    expect(c.have).toBe(0);
    expect(c.total).toBeGreaterThanOrEqual(138);
    const bulk = readBulk('bg', [{ name: 'cafe_day_2.png' }, { name: 'IMG_0012.PNG' }], p.vocabulary);
    expect(bulk).toEqual([{ file: { name: 'cafe_day_2.png' }, named: true, key: 'cafe_day', number: 2 }, { file: { name: 'IMG_0012.PNG' }, named: false }]);
  });
});

describe('the assets screen (AS-13b)', () => {
  it('a cell takes pictures without names, shows them as imported, and goes back to the standard', async () => {
    const { lib, onStatus } = show();
    expect(screen.getByRole('region', { name: '素材' })).toBeTruthy();
    expect(document.querySelector('.asset-lib-count')?.textContent).toMatch(/必須の素材 0 \/ \d+/);
    const cell = screen.getByRole('button', { name: 'GMオフィス・昼：なし' });
    fireEvent.click(cell);
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).queryByRole('button', { name: 'プロンプトをコピー' })).toBeNull(); // T16-02
    const input = within(sheet).getByLabelText('写真から追加') as HTMLInputElement;
    expect(input.accept).toBe('image/*');
    fireEvent.change(input, { target: { files: [file('IMG_1.PNG', png(1024, 1536)), file('IMG_2.PNG', png(1536, 1024))] } });
    await waitFor(() => expect(within(sheet).getByRole('status').textContent).toContain('2 件を入れました'));
    expect((await lib.assets()).map((a) => `${a.key}:${a.number}:${a.orientation}`)).toEqual(['office_day:1:portrait', 'office_day:2:landscape']);
    expect(director.provider.manifest.bg['office_day']?.[0]?.source).toBe('user');
    expect(within(sheet).getAllByRole('button', { name: '外す' }).length).toBe(2);
    fireEvent.click(within(sheet).getAllByRole('button', { name: '外す' })[0]!);
    await waitFor(() => expect(within(sheet).getAllByRole('button', { name: '外す' }).length).toBe(1));
    fireEvent.click(within(sheet).getByRole('button', { name: 'アプリの標準に戻す' }));
    await waitFor(() => expect(within(sheet).queryByRole('button', { name: '外す' })).toBeNull());
    expect(await lib.assets()).toEqual([]);
    fireEvent.click(within(sheet).getAllByRole('button', { name: '閉じる' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: '素材の状況' }));
    expect(onStatus).toHaveBeenCalled();
  }, 30_000);

  it('the weather and the page change the cells; bulk add puts named files in and asks for the rest', async () => {
    const { lib } = show();
    fireEvent.click(screen.getByRole('radio', { name: '雨' }));
    expect(screen.getByRole('button', { name: 'GMオフィス・昼・雨：なし' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: '晴れ' }));
    const input = screen.getByLabelText('まとめて追加') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file('cafe_evening.png', png(1024, 1536)), file('IMG_3.PNG', png(1024, 1536))] } });
    const table = await screen.findByRole('dialog', {}, { timeout: 5000 });
    expect(within(table).getByText('IMG_3.PNG')).toBeTruthy();
    fireEvent.click(within(table).getByRole('radio', { name: '夜' }));
    fireEvent.click(within(table).getByRole('button', { name: '1 枚を入れる' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await lib.assets()).map((a) => a.key).sort()).toEqual(['cafe_evening', 'office_night']);
    await waitFor(() => expect(screen.getByRole('button', { name: 'GMオフィス・夜：取込' })).toBeTruthy());
  }, 30_000);

  it('the sound tabs list rows; a jingle is added and played', async () => {
    const play = vi.fn(async () => {});
    vi.stubGlobal('Audio', class { onended: (() => void) | null = null; play = play; pause() {} });
    const { lib } = show();
    fireEvent.click(screen.getByRole('tab', { name: 'ジングル' }));
    fireEvent.click(screen.getByRole('button', { name: /^タッチダウン/ }));
    const sheet = await screen.findByRole('dialog');
    const input = within(sheet).getByLabelText('ファイルから追加') as HTMLInputElement;
    const mp3 = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, 0, 0, 9, 9, 9, 9]);
    fireEvent.change(input, { target: { files: [file('fanfare.mp3', mp3, 'audio/mpeg')] } });
    await waitFor(() => expect(within(sheet).getByRole('status').textContent).toContain('1 件を入れました'));
    expect((await lib.assets())[0]).toMatchObject({ kind: 'jingle', key: 'touchdown', ext: 'mp3' });
    fireEvent.click(within(sheet).getByRole('button', { name: '試しに鳴らす' }));
    expect(play).toHaveBeenCalled();
    vi.unstubAllGlobals();
  }, 30_000);

  it('the study voices (T17-06): only in a game; her → a scene → several files (OGG too), not a video', async () => {
    const play = vi.fn(async () => {});
    vi.stubGlobal('Audio', class { onended: (() => void) | null = null; play = play; pause() {} });
    // Outside a game there are no mains: no tab.
    show();
    expect(screen.queryByRole('tab', { name: 'キャラのボイス' })).toBeNull();
    cleanup();
    const lib = memoryArtLibrary();
    const mains = [
      { key: 'eva', name: 'エヴァ', firstName: 'Eva', lastName: 'Carlisle' },
      { key: 'mio', name: 'ミオ', firstName: 'Mio', lastName: 'Tachibana' },
    ] as never;
    render(
      <ArtContext.Provider value={lib}>
        <SceneCharactersContext.Provider value={mains}>
          <AssetsScreen onBack={vi.fn()} onStatus={vi.fn()} />
        </SceneCharactersContext.Provider>
      </ArtContext.Provider>,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'キャラのボイス' }));
    // The study's seven and the home, the cut-in, the MVP and the win (T21-04).
    expect(screen.getAllByRole('button', { name: /なし（文字だけ）/ })).toHaveLength(11);
    expect(screen.getByRole('button', { name: /^勝利/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^5問連続の正解/ }));
    const sheet = await screen.findByRole('dialog', { name: 'エヴァ・5問連続の正解' });
    const input = within(sheet).getByLabelText('ファイルから追加') as HTMLInputElement;
    const ogg = (n: number) => new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0, 0, 0, 0, 0, n, n]);
    const mp4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 1, 1]);
    fireEvent.change(input, { target: { files: [file('a.ogg', ogg(1), 'audio/ogg'), file('b.ogg', ogg(2), 'audio/ogg'), file('c.mp4', mp4, 'video/mp4')] } });
    await waitFor(() => expect(within(sheet).getByRole('status').textContent).toContain('2 件を入れました'));
    expect((await lib.assets()).map((r) => [r.kind, r.key, r.number, r.ext])).toEqual([
      ['voice', 'eva_streak5', 1, 'ogg'],
      ['voice', 'eva_streak5', 2, 'ogg'],
    ]);
    fireEvent.click(within(sheet).getAllByRole('button', { name: '試しに鳴らす' })[0]!);
    expect(play).toHaveBeenCalled();
    fireEvent.click(within(sheet).getAllByRole('button', { name: '外す' })[1]!);
    await waitFor(async () => expect((await lib.assets()).length).toBe(1));
    fireEvent.click(within(sheet).getAllByRole('button', { name: '閉じる' }).at(-1)!);
    await waitFor(() => expect([...document.querySelectorAll('.study-voices .asset-row-button')].map((b) => b.textContent)).toContain('5問連続の正解1本'));
    expect(document.querySelector('.study-voices')!.textContent).toContain('エヴァ（1本）');
    vi.unstubAllGlobals();
  }, 30_000);
});
