/** T21-01: the character book (docs/02 §17.5). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AlbumData, BookSaveEntry, SceneCatalog } from '../ipc/protocol.ts';
import { ArtContext, memoryArtLibrary } from '../art/library.ts';
import { Album } from './Album.tsx';
import { bookOf } from './book.ts';

afterEach(cleanup);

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
    expect(eva).toMatchObject({ filled: 2 + 1 + 1 + 1 + 1, places: 4 + 2 + 2 + 2 + 2 });
    expect(row(mio, 'collab').pictures).toBe(1);
  });

  it('a setting that shows no spots and no study leaves those kinds out', () => {
    const [eva] = bookOf(save, { characters: [], venues: [], studyCap: 0 }, { scenes: [], study: [], collab: [] });
    expect(eva!.rows.map((r) => r.kind)).toEqual(['base', 'outfit', 'memorial', 'collab']);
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
    const card = await screen.findByRole('button', { name: 'エヴァの図鑑 4/12' });
    expect(card.getAttribute('data-feel')).toBe('tap');
    fireEvent.click(card);
    const sheet = screen.getByRole('dialog', { name: 'エヴァの図鑑' });
    expect(within(sheet).getByText('基本の絵')).toBeTruthy();
    expect(within(sheet).getByText('こんな絵：エヴァのカード絵')).toBeTruthy();
    expect(within(sheet).getByText('こんな絵：エヴァの私服')).toBeTruthy();
    expect(within(sheet).getByText('こんな絵：エヴァの親密度Lv5')).toBeTruthy();
    expect(within(sheet).getByText('こんな絵：エヴァのプール')).toBeTruthy();
    // No decimals anywhere (rule 2).
    expect(sheet.textContent).not.toMatch(/\d\.\d/);
  });
});
