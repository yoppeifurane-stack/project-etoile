/** The scene photos (ADR-018, docs/11 §12, T13-03): the album's tab with NEW, and the photo a visit shows. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ArtContext, memoryArtLibrary, type ArtLibrary } from '../art/library.ts';
import type { SceneCatalog, VenueSceneView } from '../ipc/protocol.ts';
import { AlbumScenes, ScenePhotoSheet, ScenePromptContext, useVenuePhoto } from './ScenePhotos.tsx';

afterEach(cleanup);

/** A dummy PNG header of the size given (the import reads the header only; no user picture). */
function png(w: number, h: number): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => [...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]), ...chunk('IDAT', [0])]);
}

const catalog: SceneCatalog = {
  characters: [
    { key: 'eva', name: 'エヴァ', firstName: 'Eva', lastName: 'Carlisle' },
    { key: 'mio', name: 'ミオ', firstName: 'Mio', lastName: 'Tachibana' },
  ],
  // Fan service 2: the towel places (massage, spa) are not shown.
  venues: [
    { id: 'sauna', name: 'サウナ', tier: 2, location: 'sauna' },
    { id: 'pool', name: 'プール・水風呂', tier: 2, location: 'pool' },
  ],
};

async function library(): Promise<ArtLibrary> {
  const lib = memoryArtLibrary();
  await lib.sceneImport(png(600, 800), 'eva', 'sauna', 1, '2027-01-01');
  await lib.sceneImport(png(601, 800), 'eva', 'sauna', undefined, '2027-01-01');
  await lib.sceneImport(png(602, 800), 'eva', 'massage', undefined, '2027-01-01');
  return lib;
}

describe('the album of scene photos (docs/11 §12)', () => {
  it('shows the photos of the places the setting allows, NEW until opened in the viewer', async () => {
    const lib = await library();
    render(
      <ArtContext.Provider value={lib}>
        <AlbumScenes catalog={catalog} />
      </ArtContext.Provider>,
    );
    await screen.findByRole('button', { name: 'エヴァ・サウナ 1を全画面で見る' });
    expect(screen.getByRole('button', { name: 'エヴァ・サウナ 2を全画面で見る' })).toBeTruthy();
    // The massage room is above the setting: not shown.
    expect(screen.queryByRole('button', { name: /マッサージ/ })).toBeNull();
    expect(screen.getAllByText('NEW')).toHaveLength(2);
    expect(screen.getByText('NEW 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'エヴァ・サウナ 1を全画面で見る' }));
    await waitFor(() => expect(screen.getAllByText('NEW')).toHaveLength(1));
    expect((await lib.scenes()).find((p) => p.number === 1 && p.venue === 'sauna')?.seen).toBe(true);
  });

  it('says how to open them when the setting shows no place', async () => {
    render(
      <ArtContext.Provider value={memoryArtLibrary()}>
        <AlbumScenes catalog={{ ...catalog, venues: [] }} />
      </ArtContext.Provider>,
    );
    expect(await screen.findByText('設定のファンサービスを2以上にすると、場面の写真が見られます。')).toBeTruthy();
  });
});

function Probe({ scene, onRecord }: { scene: VenueSceneView; onRecord: (h: string) => void }) {
  const { photo } = useVenuePhoto(scene, onRecord);
  return <p data-testid="photo">{photo === undefined ? 'looking' : (photo ?? 'none')}</p>;
}

const scene = (visit: string, extra: Partial<VenueSceneView> = {}): VenueSceneView => ({
  venue: 'sauna',
  title: 'サウナ',
  location: 'sauna',
  cast: {},
  lines: [],
  choices: [],
  character: catalog.characters[0]!,
  visit,
  ...extra,
});

describe('the photo a visit shows (docs/11 §12)', () => {
  it('one not seen yet, marked seen and recorded; every one before any comes back', async () => {
    const lib = await library();
    const record = vi.fn();
    const shown: string[] = [];
    for (const visit of ['v1', 'v2']) {
      const { unmount } = render(
        <ArtContext.Provider value={lib}>
          <Probe scene={scene(visit, shown.length ? { lastPhoto: shown.at(-1)! } : {})} onRecord={record} />
        </ArtContext.Provider>,
      );
      await waitFor(() => expect(screen.getByTestId('photo').textContent).toMatch(/^[0-9a-f]{64}$/));
      shown.push(screen.getByTestId('photo').textContent!);
      unmount();
    }
    expect(new Set(shown).size).toBe(2);
    expect(record.mock.calls.map((c) => c[0])).toEqual(shown);
    expect((await lib.scenes()).filter((p) => p.venue === 'sauna').every((p) => p.seen)).toBe(true);
  });

  it('the recorded photo after a reload; none when she has no photo there', async () => {
    const lib = await library();
    const record = vi.fn();
    const [first] = await lib.scenes();
    render(
      <ArtContext.Provider value={lib}>
        <Probe scene={scene('v9', { photo: first!.hash })} onRecord={record} />
      </ArtContext.Provider>,
    );
    expect(screen.getByTestId('photo').textContent).toBe(first!.hash);
    expect(record).not.toHaveBeenCalled();
    cleanup();
    render(
      <ArtContext.Provider value={lib}>
        <Probe scene={scene('v10', { venue: 'pool' })} onRecord={record} />
      </ArtContext.Provider>,
    );
    await act(async () => {});
    await waitFor(() => expect(screen.getByTestId('photo').textContent).toBe('none'));
  });
});

describe('making a scene photo (docs/11 §12, T13-04)', () => {
  it('copies the prompt, shows it with other gestures on request, and takes the photos in at once', async () => {
    const lib = memoryArtLibrary();
    const prompt = vi.fn(async (c: string, v: string, seed: string) => `PROMPT ${c} ${v} ${seed}`);
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const onAdded = vi.fn();
    render(
      <ArtContext.Provider value={lib}>
        <ScenePromptContext.Provider value={prompt}>
          <ScenePhotoSheet scene={scene('v7')} onClose={() => {}} onAdded={onAdded} />
        </ScenePromptContext.Provider>
      </ArtContext.Provider>,
    );
    const copy = await screen.findByRole('button', { name: 'プロンプトをコピー' });
    await waitFor(() => expect((copy as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(copy);
    await screen.findByText('プロンプトをコピーしました。');
    expect(writeText).toHaveBeenCalledWith('PROMPT eva sauna v7|0');
    fireEvent.click(screen.getByRole('button', { name: 'プロンプトを見る' }));
    expect(await screen.findByText('PROMPT eva sauna v7|0')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ほかのしぐさにする' }));
    expect(await screen.findByText('PROMPT eva sauna v7|1')).toBeTruthy();
    // No reference picture yet: one line says what to do first.
    fireEvent.click(screen.getByRole('button', { name: '参考画像を書き出す' }));
    await screen.findByText('参考にする絵がありません。先にこの子の基本絵を入れてください。');
    // The photos chosen are numbered for her and the place.
    const input = screen.getByLabelText('写真を取り込む') as HTMLInputElement;
    expect(input.multiple).toBe(true);
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File([png(700, 900) as Uint8Array<ArrayBuffer>], 'IMG_0001.PNG')] } });
    });
    await waitFor(() => expect(onAdded).toHaveBeenCalled());
    expect((await lib.scenes()).map((p) => [p.contentKey, p.venue, p.number])).toEqual([['eva', 'sauna', 1]]);
  });
});
