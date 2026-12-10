/** The album's study photos (ADR-023, docs/11 §13, T17-02): by tier, capped by the setting, NEW, remove; her photos' sheet (T17-10). */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ArtContext, memoryArtLibrary, type ArtLibrary } from '../art/library.ts';
import type { SceneCatalog } from '../ipc/protocol.ts';
import { AlbumStudy, StudyPhotoSheet } from './StudyPhotos.tsx';
import { choose } from '../ui/testControls.ts';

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

  it('no study tier at fan service 0 or the minimal display', async () => {
    show(await library(), 0);
    expect(await screen.findByText('設定のファンサービスを1以上にすると、勉強会の写真も見られます。')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /全画面で見る/ })).toBeNull();
  });

  it('T24-01: the training photos and the clear images show at fan service 0 (and the minimal display), the study tiers do not', async () => {
    const lib = await library();
    await lib.studyImport(png(640, 800), 'eva', 5, undefined, '2027-01-01');
    await lib.studyImport(png(641, 800), 'eva', 5, undefined, '2027-01-01');
    await lib.studyImport(png(642, 800), 'mio', 6, undefined, '2027-01-01');
    show(lib, 0);
    await screen.findByRole('button', { name: 'エヴァ・トレーニング 1を全画面で見る' });
    expect(screen.getByRole('button', { name: 'エヴァ・トレーニング 2を全画面で見る' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ミオ・クリア 1を全画面で見る' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /段階\d.*全画面で見る/ })).toBeNull();
    expect(screen.getByText('NEW 3')).toBeTruthy();
    // The tier picker: the two kinds only, with their counts.
    choose('段階', 'トレーニング（2）');
    expect(screen.getAllByRole('button', { name: /全画面で見る/ })).toHaveLength(2);
    // Seen and taken off as the study photos.
    fireEvent.click(screen.getByRole('button', { name: 'エヴァ・トレーニング 1を全画面で見る' }));
    await waitFor(() => expect(screen.getByText('NEW 1')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /閉じる/ }));
    fireEvent.click(screen.getByRole('button', { name: 'エヴァ・トレーニング 2を外す' }));
    fireEvent.click(screen.getByRole('button', { name: '本当に外す' }));
    await screen.findByText('エヴァ・トレーニング 2を外しました。');
    expect((await lib.studyPhotos()).filter((p) => p.tier === 5).map((p) => [p.number, p.seen])).toEqual([[1, true]]);
    // 「写真を追加」 opens at fan service 0 too.
    fireEvent.click(screen.getByRole('button', { name: '写真を追加' }));
    await screen.findByRole('dialog', { name: 'だれの写真を追加しますか' });
  });

  it('a photo comes off after asking twice', async () => {
    const lib = await library();
    show(lib, 1);
    fireEvent.click(await screen.findByRole('button', { name: 'ミオ・段階1 1を外す' }));
    fireEvent.click(screen.getByRole('button', { name: '本当に外す' }));
    await screen.findByText('ミオ・段階1 1を外しました。');
    expect((await lib.studyPhotos()).filter((p) => p.contentKey === 'mio')).toEqual([]);
  });

});

const file = (w: number, name = `IMG_${w}.PNG`) => new File([png(w, 900) as Uint8Array<ArrayBuffer>], name);
/** The hidden file input beside a 「＋」. */
const inputOf = (plus: HTMLElement) => plus.nextElementSibling as HTMLInputElement;
const rows = () => [...document.querySelectorAll('.study-tier-row')] as HTMLElement[];
const row = (tier: number) => document.querySelector(`.study-tier-row[data-tier="${tier}"]`) as HTMLElement;

const sheet = (lib: ArtLibrary, cap: number, onClose = () => {}) =>
  render(
    <ArtContext.Provider value={lib}>
      <StudyPhotoSheet who={{ key: 'eva', name: 'エヴァ' }} cap={cap} onClose={onClose} />
    </ArtContext.Provider>,
  );

describe('her photos\' sheet (T17-10, docs/06 §4.15)', () => {
  // The cap is never 3: fan service 3 opens tier 4 with tier 3 (studyTierCap).
  it('a row a tier the setting shows: fan service 1 → 1, 2 → 2, 3 (cap 4) → 4; no pickers', async () => {
    for (const [cap, n] of [
      [1, 1],
      [2, 2],
      [4, 4],
    ] as const) {
      sheet(await library(), cap);
      await screen.findByRole('dialog', { name: 'エヴァの写真' });
      // The training's two rows (T24-01) come after the study's tiers.
      await waitFor(() => expect(rows()).toHaveLength(n + 2));
      expect(rows().map((r) => r.dataset['tier'])).toEqual([...Array.from({ length: n }, (_, i) => String(i + 1)), '5', '6']);
      expect(document.querySelector('select')).toBeNull();
      expect(screen.getAllByRole('button', { name: /に写真を追加$/ })).toHaveLength(n + 2);
      cleanup();
    }
  });

  it('T24-01: at fan service 0 the sheet has the 「トレーニング」 and 「クリア」 rows only; their 「＋」 and a drop take photos in, NEW, numbered, once', async () => {
    const lib = await library();
    sheet(lib, 0);
    await screen.findByRole('dialog', { name: 'エヴァの写真' });
    await waitFor(() => expect(rows().map((r) => r.dataset['tier'])).toEqual(['5', '6']));
    expect(within(row(5)).getByText('トレーニング')).toBeTruthy();
    expect(within(row(6)).getByText('クリア')).toBeTruthy();
    const plus = screen.getByRole('button', { name: 'トレーニングに写真を追加' });
    await act(async () => {
      fireEvent.change(inputOf(plus), { target: { files: [file(730), file(731), file(730, 'again.png')] } });
    });
    // The same picture twice is stored once.
    await waitFor(() => expect(within(row(5)).getByText('2枚')).toBeTruthy());
    expect(within(row(5)).getAllByText('NEW')).toHaveLength(2);
    await act(async () => {
      fireEvent.drop(row(6), { dataTransfer: { files: [file(732)] } });
    });
    await waitFor(() => expect(within(row(6)).getByText('1枚')).toBeTruthy());
    const mine = (await lib.studyPhotos()).filter((p) => p.contentKey === 'eva' && p.tier >= 5);
    expect(mine.map((p) => [p.tier, p.number])).toEqual([
      [5, 1],
      [5, 2],
      [6, 1],
    ]);
    fireEvent.click(within(row(6)).getByRole('button', { name: 'エヴァ・クリア 1を全画面で見る' }));
    await waitFor(async () => expect((await lib.studyPhotos()).find((p) => p.tier === 6)?.seen).toBe(true));
  });

  it('a row\'s 「＋」 takes several photos into that tier; they show in the row at once, NEW', async () => {
    const lib = await library();
    sheet(lib, 4);
    const plus = await screen.findByRole('button', { name: '段階2 水着に写真を追加' });
    const input = inputOf(plus);
    expect(input.type).toBe('file');
    expect(input.multiple).toBe(true);
    await act(async () => {
      fireEvent.change(input, { target: { files: [file(700), file(701)] } });
    });
    await waitFor(() => expect(within(row(2)).getByText('3枚')).toBeTruthy());
    expect(within(row(2)).getByText('2枚を入れました')).toBeTruthy();
    expect(within(row(2)).getAllByText('NEW')).toHaveLength(3);
    expect((await lib.studyPhotos()).filter((p) => p.contentKey === 'eva' && p.tier === 2).map((p) => p.number)).toEqual([1, 2, 3]);
    // Tier 1 untouched; the newest come first in the row.
    expect(within(row(1)).getByText('1枚')).toBeTruthy();
    expect(within(row(2)).getAllByRole('button', { name: /全画面で見る/ })[0]!.getAttribute('aria-label')).toBe('エヴァ・段階2 3を全画面で見る');
  });

  it('a drop on a row takes the photos into that tier; the border glows while over', async () => {
    const lib = await library();
    sheet(lib, 4);
    await screen.findByRole('button', { name: '段階3 タオル・下着に写真を追加' });
    fireEvent.dragOver(row(3));
    expect(row(3).classList.contains('over')).toBe(true);
    await act(async () => {
      fireEvent.drop(row(3), { dataTransfer: { files: [file(710)] } });
    });
    expect(row(3).classList.contains('over')).toBe(false);
    await waitFor(() => expect(within(row(3)).getByText('2枚')).toBeTruthy());
    expect((await lib.studyPhotos()).filter((p) => p.tier === 3).length).toBe(2);
  });

  it('4 small, then 「+n」; a tap opens the viewer and marks it seen; 「場面 +m」 from the spots', async () => {
    const lib = memoryArtLibrary();
    for (let i = 0; i < 6; i++) await lib.studyImport(png(620 + i, 800), 'eva', 1, undefined, '2027-01-01');
    await lib.sceneImport(png(900, 800), 'eva', 'sauna', undefined, '2027-01-01');
    await lib.sceneImport(png(901, 800), 'eva', 'spa', undefined, '2027-01-01');
    await lib.sceneImport(png(902, 800), 'mio', 'pool', undefined, '2027-01-01');
    sheet(lib, 4);
    await waitFor(() => expect(within(row(1)).getAllByRole('button', { name: /全画面で見る/ })).toHaveLength(4));
    expect(within(row(1)).getByText('+2')).toBeTruthy();
    await waitFor(() => expect(within(row(2)).getByText('場面 +1')).toBeTruthy());
    expect(within(row(3)).getByText('場面 +1')).toBeTruthy();
    expect(within(row(1)).queryByText(/場面/)).toBeNull();
    fireEvent.click(within(row(1)).getByRole('button', { name: 'エヴァ・段階1 6を全画面で見る' }));
    await waitFor(async () => expect((await lib.studyPhotos()).find((p) => p.number === 6)?.seen).toBe(true));
    // No taking off here.
    expect(screen.queryByRole('button', { name: /を外す$/ })).toBeNull();
  });
});

describe('the album\'s 「写真を追加」 (T17-10)', () => {
  it('filtered to her: her sheet at once', async () => {
    show(await library(), 2);
    await screen.findByRole('button', { name: 'エヴァ・段階1 1を全画面で見る' });
    choose('キャラクター', 'ミオ');
    fireEvent.click(screen.getByRole('button', { name: '写真を追加' }));
    await screen.findByRole('dialog', { name: 'ミオの写真' });
    expect(screen.queryByRole('button', { name: '‹ ほかのキャラ' })).toBeNull();
  });

  it('「全員」: the mains\' cards, then her sheet, then back to the cards; a closed sheet reads the album again', async () => {
    const lib = await library();
    show(lib, 2);
    fireEvent.click(await screen.findByRole('button', { name: '写真を追加' }));
    await screen.findByRole('dialog', { name: 'だれの写真を追加しますか' });
    fireEvent.click(screen.getByRole('button', { name: 'ミオ（写真 1）' }));
    await screen.findByRole('dialog', { name: 'ミオの写真' });
    fireEvent.click(screen.getByRole('button', { name: '‹ ほかのキャラ' }));
    await screen.findByRole('dialog', { name: 'だれの写真を追加しますか' });
    fireEvent.click(screen.getByRole('button', { name: 'エヴァ（写真 2）' }));
    const plus = await screen.findByRole('button', { name: '段階1 私服に写真を追加' });
    await act(async () => {
      fireEvent.change(inputOf(plus), { target: { files: [file(720)] } });
    });
    await waitFor(() => expect(within(row(1)).getByText('2枚')).toBeTruthy());
    fireEvent.click(screen.getAllByRole('button', { name: '閉じる' }).at(-1)!);
    await screen.findByRole('button', { name: 'エヴァ・段階1 2を全画面で見る' });
  });
});
