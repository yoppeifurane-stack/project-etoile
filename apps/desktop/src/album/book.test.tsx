/** T21-01: the character book (docs/02 §17.5). */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AlbumData, BookSaveEntry, SceneCatalog } from '../ipc/protocol.ts';
import { ArtContext, memoryArtLibrary } from '../art/library.ts';
import { Album } from './Album.tsx';
import { bookOf } from './book.ts';

afterEach(cleanup);

/** A dummy PNG header of the size given (no user picture). */
function png(w: number, h: number): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => [...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]), ...chunk('IDAT', [0])]);
}

const outfit = (id: string, picture: boolean) => ({ id, name: id === 'CASUAL' ? '私服' : 'ホーム', picture });
const save: BookSaveEntry[] = [
  { key: 'eva', name: 'エヴァ', base: ['MAIN', 'ICON'], outfits: [outfit('UNIFORM_HOME', true), outfit('CASUAL', false)], memorials: { filled: 1, empty: ['BOND5'] } },
  { key: 'mio', name: 'ミオ', base: [], outfits: [outfit('UNIFORM_HOME', false), outfit('CASUAL', false)], memorials: { filled: 0, empty: [] } },
];
const catalog: SceneCatalog = {
  characters: [],
  venues: [
    { id: 'sauna', name: 'サウナ', tier: 2, location: '' },
    { id: 'pool', name: 'プール', tier: 2, location: '' },
  ],
  studyCap: 2,
};

describe('bookOf (T21-01)', () => {
  it('counts each kind and lists the empty places; only the spots and tiers shown count', () => {
    const [eva, mio] = bookOf(save, catalog, {
      scenes: [
        { contentKey: 'eva', venue: 'sauna' },
        { contentKey: 'eva', venue: 'sauna' },
        { contentKey: 'eva', venue: 'spa' },
      ],
      study: [
        { contentKey: 'eva', tier: 1 },
        { contentKey: 'eva', tier: 4 },
      ],
      collab: [
        { partner: 'eva', guest: 'mio' },
        { partner: 'sophie', guest: 'eva' },
      ],
    });
    const row = (e: typeof eva, k: string) => e!.rows.find((r) => r.kind === k)!;
    expect(row(eva, 'base')).toMatchObject({ filled: 2, places: 4 });
    expect(row(eva, 'base').gaps.map((g) => g.id)).toEqual(['CARD', 'STAND']);
    expect(row(eva, 'outfit')).toMatchObject({ filled: 1, places: 2 });
    expect(row(eva, 'outfit').gaps).toEqual([{ kind: 'outfit', id: 'CASUAL', name: '私服' }]);
    expect(row(eva, 'memorial')).toMatchObject({ filled: 1, places: 2 });
    // Two sauna photos fill one place; the spa is not shown at this setting.
    expect(row(eva, 'scene')).toMatchObject({ pictures: 2, filled: 1, places: 2 });
    expect(row(eva, 'scene').gaps.map((g) => g.id)).toEqual(['pool']);
    // Tier 4 is above the cap (2).
    expect(row(eva, 'study')).toMatchObject({ pictures: 1, filled: 1, places: 2 });
    expect(row(eva, 'collab')).toMatchObject({ pictures: 2, places: null });
    // T24-01: the training photos and the clear images, one place each.
    expect(row(eva, 'training')).toMatchObject({ pictures: 0, filled: 0, places: 1, gaps: [{ kind: 'training', id: '5' }] });
    expect(row(eva, 'clear')).toMatchObject({ pictures: 0, filled: 0, places: 1, gaps: [{ kind: 'clear', id: '6' }] });
    expect(eva).toMatchObject({ filled: 2 + 1 + 1 + 1 + 1, places: 4 + 2 + 2 + 2 + 2 + 1 + 1 });
    expect(row(mio, 'collab').pictures).toBe(1);
  });

  it('a setting that shows no spots and no study leaves those kinds out; the training photos and the clear images stay (T24-01)', () => {
    const [eva] = bookOf(
      save,
      { characters: [], venues: [], studyCap: 0 },
      {
        scenes: [],
        study: [
          { contentKey: 'eva', tier: 2 },
          { contentKey: 'eva', tier: 5 },
          { contentKey: 'eva', tier: 5 },
          { contentKey: 'mio', tier: 6 },
        ],
        collab: [],
      },
    );
    expect(eva!.rows.map((r) => r.kind)).toEqual(['base', 'outfit', 'memorial', 'training', 'clear', 'collab']);
    expect(eva!.rows.find((r) => r.kind === 'training')).toMatchObject({ pictures: 2, filled: 1, places: 1, gaps: [] });
    expect(eva!.rows.find((r) => r.kind === 'clear')).toMatchObject({ pictures: 0, filled: 0, places: 1 });
  });
});

describe('the album\'s 図鑑 tab (T21-01)', () => {
  it('opens first with a card a main; a tap opens her sheet with the counts and the wished pictures', async () => {
    const data: AlbumData = { characters: [], scenes: catalog, book: save };
    render(
      <ArtContext.Provider value={memoryArtLibrary()}>
        <Album data={data} />
      </ArtContext.Provider>,
    );
    expect(screen.getByRole('tab', { name: '図鑑' }).getAttribute('aria-selected')).toBe('true');
    const card = await screen.findByRole('button', { name: 'エヴァの図鑑 4/14' });
    expect(card.getAttribute('data-feel')).toBe('tap');
    fireEvent.click(card);
    const sheet = screen.getByRole('dialog', { name: 'エヴァの図鑑' });
    expect(within(sheet).getByText('基本の絵')).toBeTruthy();
    expect(within(sheet).getByText('こんな絵：エヴァのカード絵')).toBeTruthy();
    expect(within(sheet).getByText('こんな絵：エヴァの私服')).toBeTruthy();
    expect(within(sheet).getByText('こんな絵：エヴァの親密度Lv5')).toBeTruthy();
    expect(within(sheet).getByText('こんな絵：エヴァのプール')).toBeTruthy();
    // T24-01: the two kinds of the training, by their own lines.
    expect(within(sheet).getByText('トレーニングの写真')).toBeTruthy();
    expect(within(sheet).getByText('トレーニングの写真がほしい')).toBeTruthy();
    expect(within(sheet).getByText('クリア画像がほしい')).toBeTruthy();
    // No decimals anywhere (rule 2).
    expect(sheet.textContent).not.toMatch(/\d\.\d/);
  });

  it('an empty study tier has its 「＋」: photos straight into that tier, the count going up in place (T17-10)', async () => {
    const data: AlbumData = { characters: [], scenes: catalog, book: save };
    const lib = memoryArtLibrary();
    render(
      <ArtContext.Provider value={lib}>
        <Album data={data} />
      </ArtContext.Provider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /^エヴァの図鑑/ }));
    const sheet = screen.getByRole('dialog', { name: 'エヴァの図鑑' });
    expect(within(sheet).getByText('こんな絵：エヴァの段階2 水着')).toBeTruthy();
    const plus = within(sheet).getByRole('button', { name: 'エヴァの段階2 水着に写真を追加' });
    // Only the study's lines have it, and the training's two (T24-01).
    expect(within(sheet).getAllByRole('button', { name: /に写真を追加$/ })).toHaveLength(4);
    expect((plus.nextElementSibling as HTMLInputElement).multiple).toBe(true);
    await act(async () => {
      fireEvent.change(plus.nextElementSibling!, { target: { files: [new File([png(700, 900) as Uint8Array<ArrayBuffer>], 'IMG_1.PNG')] } });
    });
    await within(sheet).findByText('1枚を入れました');
    expect((await lib.studyPhotos()).map((p) => [p.contentKey, p.tier, p.number])).toEqual([['eva', 2, 1]]);
    await waitFor(() => expect(within(sheet).queryByText('こんな絵：エヴァの段階2 水着')).toBeNull());
    expect(screen.getByRole('dialog', { name: 'エヴァの図鑑' })).toBeTruthy();
  });

  it('T24-01: at fan service 0 the book still has 「トレーニングの写真がほしい」 with its 「＋」, into the training tier', async () => {
    const data: AlbumData = { characters: [], scenes: { ...catalog, venues: [], studyCap: 0 }, book: save };
    const lib = memoryArtLibrary();
    render(
      <ArtContext.Provider value={lib}>
        <Album data={data} />
      </ArtContext.Provider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /^エヴァの図鑑/ }));
    const sheet = screen.getByRole('dialog', { name: 'エヴァの図鑑' });
    expect(within(sheet).queryByText(/段階/)).toBeNull();
    const plus = within(sheet).getByRole('button', { name: 'エヴァのトレーニングに写真を追加' });
    expect(within(sheet).getByRole('button', { name: 'エヴァのクリアに写真を追加' })).toBeTruthy();
    await act(async () => {
      fireEvent.change(plus.nextElementSibling!, { target: { files: [new File([png(710, 900) as Uint8Array<ArrayBuffer>], 'IMG_2.PNG')] } });
    });
    await within(sheet).findByText('1枚を入れました');
    expect((await lib.studyPhotos()).map((p) => [p.contentKey, p.tier, p.number])).toEqual([['eva', 5, 1]]);
    await waitFor(() => expect(within(sheet).queryByText('トレーニングの写真がほしい')).toBeNull());
    // The album's tab is 「学習の写真」 and shows at this setting.
    expect(screen.getByRole('tab', { name: '学習の写真' })).toBeTruthy();
  });
});
