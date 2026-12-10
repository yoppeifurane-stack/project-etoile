/**
 * Pictures without file names (T3-14): the visual tab's bulk add (families, file-time order,
 * the confirmation table) and a picture dropped on a roster row.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from '../worker/jobs.ts';
import type { JobResult, WorkerJob } from '../ipc/protocol.ts';
import { ArtContext, memoryArtLibrary } from '../art/library.ts';
import { VisualTab, type VisualActions } from './VisualTab.tsx';
import { Roster, rosterOrder } from './Roster.tsx';
import { saveMainFromFile } from './BulkAdd.tsx';
import { SceneCharactersContext } from '../album/ScenePhotos.tsx';
import { choose, pickerValue } from '../ui/testControls.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

async function newGame() {
  const store = browserSaveStore(await sqlJs);
  const db = store.executor;
  await runJob(
    { kind: 'newGame', masterSeed: '20270301', difficulty: 'VETERAN', now: '2027-03-01T10:00:00Z' },
    db,
  );
  const run = <K extends WorkerJob['kind']>(job: Extract<WorkerJob, { kind: K }>) =>
    runJob(job, db) as Promise<Extract<JobResult, { kind: K }>>;
  return { db, run };
}

/** A made-up PNG header (1200 × 1600, RGBA): the in-memory library reads the header only. */
function png(w = 1200, h = 1600, colorType = 6): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => [
    ...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0,
  ]; // prettier-ignore
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', [...u32(w), ...u32(h), 8, colorType, 0, 0, 0]),
    ...chunk('IDAT', [0]),
  ]); // prettier-ignore
}

const file = (name: string, bytes: Uint8Array, time: number) =>
  new File([bytes as Uint8Array<ArrayBuffer>], name, { lastModified: time });

function actionsFor(run: Awaited<ReturnType<typeof newGame>>['run'], player: string) {
  const saved: unknown[][] = [];
  const actions: VisualActions = {
    load: async () => (await run({ kind: 'visual', player })).data,
    save: async (slots) => {
      saved.push([...slots]);
      return (await run({ kind: 'saveVisual', player, slots })).data;
    },
    restore: async (slot, version) =>
      (await run({ kind: 'restoreVisual', player, slot, version })).data,
    clear: async () => (await run({ kind: 'clearVisual', player })).data,
    saveAppearance: async (appearance, memo) =>
      (await run({ kind: 'saveAppearance', player, appearance, memo })).data,
  };
  return { actions, saved };
}

describe('bulk add (T3-14)', () => {
  it('a scene photo named 名_姓_場所_番号 goes to the scene photos, not into a slot (T13-03)', async () => {
    const { run } = await newGame();
    const roster = (await run({ kind: 'roster' })).data;
    const p = roster.players[0]!;
    const { actions, saved } = actionsFor(run, p.id);
    const lib = memoryArtLibrary();
    render(
      <ArtContext.Provider value={lib}>
        <SceneCharactersContext.Provider value={[{ key: 'eva', name: 'エヴァ', firstName: 'Eva', lastName: 'Carlisle' }]}>
          <VisualTab p={p} club={roster.club} actions={actions} now={() => '2027-03-01T10:00:00Z'} />
        </SceneCharactersContext.Provider>
      </ArtContext.Provider>,
    );
    await screen.findByRole('heading', { name: 'まとめて追加' });
    const input = screen.getByLabelText('画像を選ぶ（複数可）') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { files: [file('eva_carlisle_sauna_03.png', png(900, 1200, 2), 1), file('Eva_Carlisle_Spa_01.jpg', png(901, 1200, 2), 2)] } });
    });
    await screen.findByText('場面の写真 2 枚を入れました（アルバムの「場面の写真」）。');
    expect((await lib.scenes()).map((x) => [x.contentKey, x.venue, x.number])).toEqual([
      ['eva', 'sauna', 3],
      ['eva', 'spa', 1],
    ]);
    expect(saved).toHaveLength(0);
    cleanup();
  });

  it('a study photo named 名_姓_study<段階>_番号 goes to the study photos, not into a slot (T17-02)', async () => {
    const { run } = await newGame();
    const roster = (await run({ kind: 'roster' })).data;
    const p = roster.players[0]!;
    const { actions, saved } = actionsFor(run, p.id);
    const lib = memoryArtLibrary();
    render(
      <ArtContext.Provider value={lib}>
        <SceneCharactersContext.Provider value={[{ key: 'eva', name: 'エヴァ', firstName: 'Eva', lastName: 'Carlisle' }]}>
          <VisualTab p={p} club={roster.club} actions={actions} now={() => '2027-03-01T10:00:00Z'} />
        </SceneCharactersContext.Provider>
      </ArtContext.Provider>,
    );
    await screen.findByRole('heading', { name: 'まとめて追加' });
    const input = screen.getByLabelText('画像を選ぶ（複数可）') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, {
        target: {
          files: [
            file('eva_carlisle_study3_02.png', png(900, 1200, 3), 1),
            file('Eva_STUDY_1.jpg', png(901, 1200, 3), 2),
            // T24-01: the training photos and the clear images, by full name or key, any case.
            file('eva_carlisle_training_03.png', png(902, 1200, 3), 3),
            file('EVA_Training.png', png(903, 1200, 3), 4),
            file('eva_clear_01.webp', png(904, 1200, 3), 5),
          ],
        },
      });
    });
    await screen.findByText('学習の写真 5 枚を入れました（アルバムの「学習の写真」）。');
    expect((await lib.studyPhotos()).map((x) => [x.contentKey, x.tier, x.number])).toEqual([
      ['eva', 1, 1],
      ['eva', 3, 2],
      ['eva', 5, 3],
      ['eva', 5, 4],
      ['eva', 6, 1],
    ]);
    expect(saved).toHaveLength(0);
    cleanup();
  });

  it('sorts pictures into families by shape, orders them by file time, and can be corrected', async () => {
    const { run } = await newGame();
    const roster = (await run({ kind: 'roster' })).data;
    const p = roster.players[0]!;
    const { actions, saved } = actionsFor(run, p.id);
    render(
      <ArtContext.Provider value={memoryArtLibrary()}>
        <VisualTab p={p} club={roster.club} actions={actions} now={() => '2027-03-01T10:00:00Z'} />
      </ArtContext.Provider>,
    );
    await screen.findByRole('heading', { name: 'まとめて追加' });
    const input = screen.getByLabelText('画像を選ぶ（複数可）') as HTMLInputElement;
    expect(input.multiple).toBe(true);
    await act(async () => {
      fireEvent.change(input, {
        target: {
          files: [
            file('zz.png', png(1200, 1600, 2), 3000), // card, second → away
            file('b.png', png(1200, 2400, 6), 2000), // stand, second → smile
            file('a.png', png(1200, 2400, 6), 1000), // stand, first → normal
            file('m.png', png(1200, 1600, 2), 500), // card, first → main
            file('wide.png', png(1920, 1080, 2), 100), // neither
            file('x.gif', new TextEncoder().encode('GIF89a'), 0),
          ],
        },
      });
    });
    const table = await screen.findByRole('list', { name: '割り当ての確認' });
    const target = (f: string) => pickerValue(`${f} の割り当て先`, table);
    expect(target('zz.png')).toBe('カード絵・衣装：アウェイ');
    expect(target('b.png')).toBe('立ち絵・表情：笑顔');
    expect(target('a.png')).toBe('立ち絵・表情：通常');
    expect(target('m.png')).toBe('メイン');
    expect(target('wide.png')).toBe('（使わない）');
    expect(within(table).getByText('自動では決まらない')).toBeTruthy();
    expect(within(table).getByText('PNG・JPEG・WebP のファイルではありません。')).toBeTruthy();
    expect(table.querySelectorAll('.art-frame, img').length).toBeGreaterThanOrEqual(5);

    // A clash blocks 「反映」 until it is put right.
    choose('wide.png の割り当て先', /^メイン$/, table);
    expect(within(table).getAllByText('割り当て先が重複しています')).toHaveLength(2);
    const apply = screen.getByRole('button', { name: '5件を反映' }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    choose('wide.png の割り当て先', /^カード絵・イベント衣装1$/, table);
    expect(apply.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(apply);
    });
    await screen.findByText('5枚の画像を反映しました。');
    // The pictures she has now, each with its name (T9-10): the icon and card cut from the main one are not listed.
    const list = await screen.findByRole('region', { name: '取り込んだ画像（5枚）' });
    expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'メイン',
      'カード絵・イベント衣装1',
      'カード絵・衣装：アウェイ',
      '立ち絵・表情：通常',
      '立ち絵・表情：笑顔',
    ]);
    fireEvent.click(within(list).getByRole('button', { name: '立ち絵・表情：笑顔を全画面で見る' }));
    expect(screen.getByRole('dialog', { name: '立ち絵・表情：笑顔（全画面）' })).toBeTruthy();
    expect(screen.getByText('5 / 5')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    const slots = saved[0] as { slot: string; variant?: string; crop: unknown }[];
    expect(slots.map((s) => (s.variant ? `${s.slot}:${s.variant}` : s.slot)).sort()).toEqual(
      ['CARD', 'CARD:EVENT_1', 'CARD:UNIFORM_AWAY', 'ICON', 'MAIN', 'STAND', 'STAND:SMILE'].sort(),
    );
    const v = (await run({ kind: 'visual', player: p.id })).data;
    expect(v.art.MAIN).toBeTruthy();
    expect(v.art.STAND).toBeTruthy();
    expect(
      v.history
        .filter((x) => x.variant !== '')
        .map((x) => x.variant)
        .sort(),
    ).toEqual(['EVENT_1', 'SMILE', 'UNIFORM_AWAY']);
    // The slot table counts the standing picture's variants.
    await screen.findByText(/表情 2\/6・衣装 2/);
  }, 30_000); // a new game first; the pickers open sheets (slow under a loaded runner)

  it('a picture dropped on a roster row becomes the main picture after confirming', async () => {
    const { run } = await newGame();
    const roster = (await run({ kind: 'roster' })).data;
    const lib = memoryArtLibrary();
    const dropped: string[] = [];
    const onDropMain = async (id: string, f: File) => {
      dropped.push(id);
      await saveMainFromFile(lib, f, '', actionsFor(run, id).actions.save);
    };
    render(
      <ArtContext.Provider value={lib}>
        <Roster data={roster} view="list" onOpen={() => {}} onDropMain={onDropMain} />
      </ArtContext.Provider>,
    );
    const p = rosterOrder(roster.players, 'ALL')[0]!;
    const row = screen.getByRole('button', { name: new RegExp(`^${p.name}（`) }).closest('li')!;
    // Two files at once are refused; one asks first and can be cancelled.
    fireEvent.drop(row, {
      dataTransfer: { files: [file('a.png', png(), 1), file('b.png', png(), 2)] },
    });
    expect(screen.getByRole('alert').textContent).toBe('画像は1枚だけドロップしてください。');
    fireEvent.drop(row, { dataTransfer: { files: [file('a.png', png(), 1)] } });
    const ask = screen.getByRole('alertdialog');
    expect(ask.textContent).toContain(`a.png を ${p.name} のメイン画像にしますか？`);
    fireEvent.click(within(ask).getByRole('button', { name: 'やめる' }));
    expect(dropped).toEqual([]);
    fireEvent.drop(row, { dataTransfer: { files: [file('a.png', png(), 1)] } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'メイン画像にする' }));
    });
    await screen.findByText(`${p.name} のメイン画像を設定しました。`);
    expect(dropped).toEqual([p.id]);
    const v = (await run({ kind: 'visual', player: p.id })).data;
    expect(Object.keys(v.art).sort()).toEqual(['CARD', 'ICON', 'MAIN']);
  });

  it('a dropped file that is not a picture is refused with the check message', async () => {
    const lib = memoryArtLibrary();
    const saves: unknown[] = [];
    await expect(
      saveMainFromFile(lib, file('x.gif', new TextEncoder().encode('GIF89a'), 0), '', async (s) =>
        saves.push(s),
      ),
    ).rejects.toThrow('PNG・JPEG・WebP のファイルではありません。');
    expect(saves).toEqual([]);
  });
});
