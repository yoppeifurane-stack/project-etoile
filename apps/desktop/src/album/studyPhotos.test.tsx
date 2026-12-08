/** The album's study photos (ADR-023, docs/11 §13, T17-02): by tier, capped by the setting, NEW, remove, adding without names. */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ArtContext, memoryArtLibrary, type ArtLibrary } from '../art/library.ts';
import type { SceneCatalog } from '../ipc/protocol.ts';
import { AlbumStudy } from './StudyPhotos.tsx';

afterEach(cleanup);

/** A dummy PNG header of the size given (no user picture). */
function png(w: number, h: number): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => [...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]), ...chunk('IDAT', [0])]);
}

const catalog = (studyCap: number): SceneCatalog => ({
  characters: [
    { key: 'eva', name: 'エヴァ', firstName: 'Eva', lastName: 'Carlisle' },
    { key: 'mio', name: 'ミオ', firstName: 'Mio', lastName: 'Tachibana' },
  ],
  venues: [],
  studyCap,
});

async function library(): Promise<ArtLibrary> {
  const lib = memoryArtLibrary();
  await lib.studyImport(png(600, 800), 'eva', 1, 1, '2027-01-01');
  await lib.studyImport(png(601, 800), 'eva', 2, 1, '2027-01-01');
  await lib.studyImport(png(602, 800), 'eva', 3, 1, '2027-01-01');
  await lib.studyImport(png(603, 800), 'eva', 4, 1, '2027-01-01');
  await lib.studyImport(png(604, 800), 'mio', 1, 1, '2027-01-01');
  return lib;
}

const show = (lib: ArtLibrary, cap: number) =>
  render(
    <ArtContext.Provider value={lib}>
      <AlbumStudy catalog={catalog(cap)} />
    </ArtContext.Provider>,
  );

describe('the album of study photos (docs/11 §13)', () => {
  it('fan service 2 shows tiers 1 and 2 only, counted per character; NEW until opened', async () => {
    const lib = await library();
    show(lib, 2);
    await screen.findByRole('button', { name: 'エヴァ・段階1 1を全画面で見る' });
    expect(screen.getByRole('button', { name: 'エヴァ・段階2 1を全画面で見る' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /段階3/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /段階4/ })).toBeNull();
    expect(screen.getByText('NEW 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'エヴァ・段階1 1を全画面で見る' }));
    await waitFor(() => expect(screen.getByText('NEW 2')).toBeTruthy());
    expect((await lib.studyPhotos()).find((p) => p.contentKey === 'eva' && p.tier === 1)?.seen).toBe(true);
  });

  it('fan service 3 shows every tier, the last photo too', async () => {
    show(await library(), 4);
    await screen.findByRole('button', { name: 'エヴァ・段階4 1を全画面で見る' });
    expect(screen.getAllByText('NEW')).toHaveLength(5);
  });

  it('nothing at fan service 0 or the minimal display', async () => {
    show(await library(), 0);
    expect(await screen.findByText('設定のファンサービスを1以上にすると、勉強会の写真が見られます。')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /全画面で見る/ })).toBeNull();
  });

  it('a photo comes off after asking twice', async () => {
    const lib = await library();
    show(lib, 1);
    fireEvent.click(await screen.findByRole('button', { name: 'ミオ・段階1 1を外す' }));
    fireEvent.click(screen.getByRole('button', { name: '本当に外す' }));
    await screen.findByText('ミオ・段階1 1を外しました。');
    expect((await lib.studyPhotos()).filter((p) => p.contentKey === 'mio')).toEqual([]);
  });

  it('adds photos for a character and a tier without file names', async () => {
    const lib = memoryArtLibrary();
    show(lib, 2);
    fireEvent.click(await screen.findByRole('button', { name: '写真を追加' }));
    const input = screen.getByLabelText('写真を取り込む') as HTMLInputElement;
    expect(input.multiple).toBe(true);
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File([png(700, 900) as Uint8Array<ArrayBuffer>], 'IMG_0001.PNG'), new File([png(701, 900) as Uint8Array<ArrayBuffer>], 'IMG_0002.PNG')] } });
    });
    await waitFor(async () => expect((await lib.studyPhotos()).map((p) => [p.contentKey, p.tier, p.number])).toEqual([
      ['eva', 1, 1],
      ['eva', 1, 2],
    ]));
  });
});
