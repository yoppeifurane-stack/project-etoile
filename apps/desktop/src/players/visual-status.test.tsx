/**
 * T3-13: the appearance profile in the visual tab (the prompt helper went in T16-02), and the roster's visual
 * status (bulk import with the confirmation table, missing pictures).
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from '../worker/jobs.ts';
import type { JobResult, WorkerJob } from '../ipc/protocol.ts';
import { ArtContext, memoryArtLibrary } from '../art/library.ts';
import { VisualTab, type VisualActions } from './VisualTab.tsx';
import { VisualStatus, type VisualStatusActions } from './VisualStatus.tsx';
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

/** A made-up PNG header; `seed` changes the bytes (another file). */
function png(w = 1200, h = 1600, seed = 0): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => [
    ...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0,
  ]; // prettier-ignore
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]),
    ...chunk('IDAT', [seed]),
  ]); // prettier-ignore
}
const file = (name: string, seed = 0) =>
  new File([png(1200, 1600, seed) as Uint8Array<ArrayBuffer>], name);

describe('appearance (T3-13)', () => {
  it('edits the profile; no prompt helper (T16-02)', async () => {
    const { run } = await newGame();
    const roster = (await run({ kind: 'roster' })).data;
    const p = roster.players[0]!;
    const actions: VisualActions = {
      load: async () => (await run({ kind: 'visual', player: p.id })).data,
      save: async (slots) => (await run({ kind: 'saveVisual', player: p.id, slots })).data,
      restore: async (slot, version) =>
        (await run({ kind: 'restoreVisual', player: p.id, slot, version })).data,
      clear: async () => (await run({ kind: 'clearVisual', player: p.id })).data,
      saveAppearance: async (appearance, memo) =>
        (await run({ kind: 'saveAppearance', player: p.id, appearance, memo })).data,
    };
    render(
      <ArtContext.Provider value={memoryArtLibrary()}>
        <VisualTab p={p} club={roster.club} actions={actions} now={() => ''} />
      </ArtContext.Provider>,
    );
    const look = await screen.findByRole('region', { name: '外見プロフィール' });
    fireEvent.click(within(look).getByRole('button', { name: '編集' }));
    choose('髪型', 'ボブ', look);
    choose('髪色', '赤毛', look);
    expect(pickerValue('髪型', look)).toBe('ボブ');
    // T12-16: the features are chips (pressed or not), the build a switch.
    const glasses = within(within(look).getByRole('group', { name: '特徴' })).getByRole('button', { name: '眼鏡' });
    const wasOn = glasses.getAttribute('aria-pressed') === 'true';
    fireEvent.click(glasses);
    expect(glasses.getAttribute('aria-pressed')).toBe(String(!wasOn));
    fireEvent.click(glasses);
    fireEvent.click(within(within(look).getByRole('radiogroup', { name: '体格' })).getByRole('radio', { name: '筋肉質' }));
    fireEvent.change(within(look).getByLabelText('メモ'), { target: { value: 'scar on chin' } });
    await act(async () => {
      fireEvent.click(within(look).getByRole('button', { name: '保存' }));
    });
    await within(look).findByText(/赤毛／ボブ／ミディアム／.*筋肉質.*scar on chin/);

    // No prompt helper any more (T16-02).
    expect(screen.queryByRole('region', { name: 'プロンプト補助' })).toBeNull();
  }, 30_000);
});

describe('visual status (T3-13)', () => {
  it('bulk import: the table, a hand correction, apply; missing pictures', async () => {
    const { run } = await newGame();
    let data = (await run({ kind: 'visualStatus' })).data;
    expect(data.players.every((p) => !p.has.MAIN)).toBe(true);
    const numbered = data.players.filter((p) => p.jersey !== undefined);
    const a = numbered[0];
    const b = numbered.find((p) => p !== a && lastNameUnique(data, p.name));
    const lastName = (n: string) => n.split(' ').at(-1)!.toLowerCase();
    const calls: string[] = [];
    const actions: VisualStatusActions = {
      saveSettings: async (settings) => {
        calls.push('settings');
        return (data = (await run({ kind: 'saveVisualSettings', settings })).data);
      },
      bulk: async (items) => {
        calls.push(`bulk:${items.length}`);
        return (data = (await run({ kind: 'bulkVisual', items })).data);
      },
      replace: async (from, to) => {
        calls.push('replace');
        return (data = (await run({ kind: 'replaceAsset', from, to })).data);
      },
    };
    const lib = memoryArtLibrary();
    const view = (d: typeof data) => (
      <ArtContext.Provider value={lib}>
        <VisualStatus data={d} actions={actions} onOpen={() => {}} now={() => '2027'} />
      </ArtContext.Provider>
    );
    const { rerender } = render(view(data));
    expect(screen.getAllByText('未設定').length).toBe(data.players.length);
    const input = screen.getByLabelText('ファイルを選ぶ');
    await act(async () => {
      fireEvent.change(input, {
        target: {
          files: [
            file(`${a!.jersey}_main.png`, 1),
            file(`${lastName(b!.name)}_card.png`, 2),
            file(`${a!.jersey}_stand_smile.png`, 3),
            file('mystery_main.png', 4),
            new File([new TextEncoder().encode('GIF89a')], `${b!.jersey}_icon.gif`),
          ],
        },
      });
    });
    expect(await screen.findAllByText('対応できた')).toHaveLength(3);
    expect(screen.getByText('選手が見つからない')).toBeTruthy();
    expect(screen.getByText('PNG・JPEG・WebP のファイルではありません。')).toBeTruthy();
    // Give the unknown file to player b by hand (the fourth row's player picker).
    const bulkRows = within(screen.getByRole('list', { name: '対応付けの確認' })).getAllByRole('listitem');
    expect(bulkRows).toHaveLength(5);
    choose('選手', new RegExp(`${b!.name}（`), bulkRows[3]!);
    expect(pickerValue('選手', bulkRows[3]!)).toContain(b!.name);
    const okCount = screen.getAllByText('対応できた').length;
    expect(okCount).toBe(4);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: `${okCount}件を反映` }));
    });
    await screen.findByText(`${okCount}件の画像を反映しました。`);
    rerender(view(data));
    const rowA = data.players.find((p) => p.id === a!.id)!;
    expect(rowA.has).toEqual({ MAIN: true, ICON: true, CARD: true, STAND: false });
    expect(rowA.variants).toBe(1);
    expect(rowA.art?.ICON?.crop).not.toBeNull();
    // The least done first.
    expect(data.players.at(-1)!.has.CARD).toBe(true);

    // No team style or team sheet for prompts any more (T16-02).
    expect(screen.queryByRole('region', { name: /チームの画風/ })).toBeNull();

    // A picture the library no longer has (another computer): given again.
    const lost = 'e'.repeat(64);
    await run({
      kind: 'bulkVisual',
      items: [{ player: a!.id, slot: 'CARD', hash: lost, crop: { x: 0, y: 0, w: 1, h: 1 } }],
    });
    data = (await run({ kind: 'visualStatus' })).data;
    rerender(view(data));
    const missing = screen.getByRole('region', { name: '見つからない画像' });
    await within(missing).findByText(lost.slice(0, 12));
    await act(async () => {
      fireEvent.change(within(missing).getByLabelText('画像を指定し直す'), {
        target: { files: [file('again.png', 9)] },
      });
    });
    await waitFor(() => expect(calls).toContain('replace'));
    const card = data.players.find((p) => p.id === a!.id)!.art!.CARD!;
    expect(card.hash).not.toBe(lost);
    expect(card.crop).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  }, 30_000);
});

function lastNameUnique(d: { players: readonly { name: string }[] }, name: string) {
  const last = name.split(' ').at(-1);
  return d.players.filter((p) => p.name.split(' ').at(-1) === last).length === 1;
}
