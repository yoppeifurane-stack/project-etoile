/**
 * T3-13: the appearance profile and the prompt helper in the visual tab, and the roster's visual
 * status (bulk import with the confirmation table, team style, missing pictures).
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from '../worker/jobs.ts';
import type { JobResult, WorkerJob } from '../ipc/protocol.ts';
import { ArtContext, memoryArtLibrary } from '../art/library.ts';
import { VisualTab, type VisualActions } from './VisualTab.tsx';
import { VisualStatus, type VisualStatusActions } from './VisualStatus.tsx';
import { choose, isOn, pickerValue, toggleSwitch } from '../ui/testControls.ts';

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

describe('appearance and prompt (T3-13)', () => {
  it('edits the profile and copies a prompt that follows it', async () => {
    const { run } = await newGame();
    const roster = (await run({ kind: 'roster' })).data;
    const p = roster.players[0]!;
    await run({
      kind: 'saveVisualSettings',
      settings: { teamStyle: 'soft watercolor style', uniformNote: '' },
    });
    const actions: VisualActions = {
      load: async () => (await run({ kind: 'visual', player: p.id })).data,
      save: async (slots) => (await run({ kind: 'saveVisual', player: p.id, slots })).data,
      restore: async (slot, version) =>
        (await run({ kind: 'restoreVisual', player: p.id, slot, version })).data,
      clear: async () => (await run({ kind: 'clearVisual', player: p.id })).data,
      saveAppearance: async (appearance, memo) =>
        (await run({ kind: 'saveAppearance', player: p.id, appearance, memo })).data,
    };
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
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

    const helper = screen.getByRole('region', { name: 'プロンプト補助' });
    const text = within(helper).getByRole('textbox', { name: 'プロンプト' }) as HTMLTextAreaElement;
    expect(text.value).toMatch(/^soft watercolor style\nadult woman, \d+ years old/);
    expect(text.value).toMatch(/medium-length bob red hair/);
    expect(text.value).toMatch(/scar on chin/);
    fireEvent.click(within(within(helper).getByRole('radiogroup', { name: 'スロット' })).getByRole('radio', { name: '立ち絵' }));
    choose('表情', '笑顔', helper);
    expect(text.value).toMatch(/warm smile/);
    expect(text.value).toMatch(/knee-up standing pose/);
    // The helmet is a switch (T12-16): on, the text changes; off again for the rest.
    const before = text.value;
    fireEvent.click(toggleSwitch('ヘルメットを持つ', helper));
    expect(isOn('ヘルメットを持つ', helper)).toBe(true);
    expect(text.value).not.toBe(before);
    fireEvent.click(toggleSwitch('ヘルメットを持つ', helper));
    expect(text.value).toBe(before);
    await act(async () => {
      fireEvent.click(within(helper).getByRole('button', { name: 'コピー' }));
    });
    expect(writeText).toHaveBeenCalledWith(text.value);
    await within(helper).findByRole('status');

    // A Japanese copy of the template, saved as the user's own.
    choose(/^テンプレート(?!を)/, '標準（日本語）', helper);
    expect(pickerValue(/^テンプレート(?!を)/, helper)).toBe('標準（日本語）');
    expect(text.value).toMatch(/^soft watercolor style\n成人女性、\d+歳、/);
    fireEvent.click(within(helper).getByRole('button', { name: 'テンプレートを編集' }));
    fireEvent.change(within(helper).getByLabelText('名前'), { target: { value: '短い版' } });
    fireEvent.change(within(helper).getByLabelText('テンプレートの本文'), {
      target: { value: '{hair_color}の髪、{framing}' },
    });
    await act(async () => {
      fireEvent.click(within(helper).getByRole('button', { name: '新しいテンプレートとして保存' }));
    });
    await waitFor(() => expect(text.value).toMatch(/^成人女性、\d+歳、\n赤の髪、膝上の立ちポーズ/));
  }, 30_000);
});

describe('visual status (T3-13)', () => {
  it('bulk import: the table, a hand correction, apply; team style; missing pictures', async () => {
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

    // Team style.
    const team = screen.getByRole('region', { name: 'チームの画風（プロンプトの共通部分）' });
    fireEvent.change(within(team).getByLabelText(/チーム共通スタイル/), {
      target: { value: 'flat illustration' },
    });
    await act(async () => {
      fireEvent.click(within(team).getByRole('button', { name: '保存' }));
    });
    expect(data.settings.teamStyle).toBe('flat illustration');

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
