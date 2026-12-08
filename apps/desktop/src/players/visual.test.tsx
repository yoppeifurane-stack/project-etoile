/**
 * Imported pictures (T3-12): the visual jobs on the browser store, and the visual tab with the
 * in-memory library (check → crop → save → history → back to generated).
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from '../worker/jobs.ts';
import type { JobResult, VisualData, WorkerJob } from '../ipc/protocol.ts';
import { ArtContext, memoryArtLibrary } from '../art/library.ts';
import { VisualTab, type VisualActions } from './VisualTab.tsx';
import { Roster } from './Roster.tsx';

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
const H1 = 'a'.repeat(64);

describe('visual jobs (T3-12)', () => {
  it('own players can be edited; the roster shows the active pictures', async () => {
    const { db, run } = await newGame();
    const roster = (await run({ kind: 'roster' })).data;
    const me = roster.players[0]!;
    const v0 = (await run({ kind: 'visual', player: me.id })).data;
    expect(v0).toMatchObject({ player: me.id, editable: true, art: {}, history: [] });
    expect(v0.settings).toEqual({ teamStyle: '', uniformNote: '' });
    const crop = { x: 0.2, y: 0.1, w: 0.5, h: 0.375 };
    const v1 = (
      await run({
        kind: 'saveVisual',
        player: me.id,
        slots: [
          { slot: 'MAIN', hash: H1, crop: null, focal: [0.5, 0.3] },
          { slot: 'ICON', hash: H1, crop },
        ],
      })
    ).data;
    expect(v1.art.ICON).toEqual({ hash: H1, crop });
    expect(v1.history).toHaveLength(2);
    const after = (await run({ kind: 'roster' })).data.players.find((p) => p.id === me.id)!;
    expect(after.art?.MAIN?.focal).toEqual([0.5, 0.3]);
    const cleared = (await run({ kind: 'clearVisual', player: me.id })).data;
    expect(cleared.art).toEqual({});
    const back = (await run({ kind: 'restoreVisual', player: me.id, slot: 'ICON', version: 1 }))
      .data;
    expect(back.art.ICON?.hash).toBe(H1);
    // Another club's player (never on the user's club) keeps the generated portrait.
    const [other] = await db.query(
      `SELECT p.player_id FROM players p JOIN teams t ON t.team_id = p.team_id
        WHERE t.abbr <> ? ORDER BY p.player_id LIMIT 1`,
      [roster.club.abbr],
    );
    const id = `P${Number(other!['player_id'])}`;
    expect((await run({ kind: 'visual', player: id })).data.editable).toBe(false);
    await expect(
      run({ kind: 'saveVisual', player: id, slots: [{ slot: 'ICON', hash: H1, crop: null }] }),
    ).rejects.toThrow(/cannot be edited/);
  });
});

describe('visual tab (T3-12)', () => {
  it('check, crop, preview and save; history and back to generated', async () => {
    const { run } = await newGame();
    const roster = (await run({ kind: 'roster' })).data;
    const p = roster.players[0]!;
    const saved: unknown[] = [];
    const actions: VisualActions = {
      load: async () => (await run({ kind: 'visual', player: p.id })).data,
      save: async (slots) => {
        saved.push(slots);
        return (await run({ kind: 'saveVisual', player: p.id, slots })).data;
      },
      restore: async (slot, version) =>
        (await run({ kind: 'restoreVisual', player: p.id, slot, version })).data,
      clear: async () => (await run({ kind: 'clearVisual', player: p.id })).data,
      saveAppearance: async (appearance, memo) =>
        (await run({ kind: 'saveAppearance', player: p.id, appearance, memo })).data,
    };
    const lib = memoryArtLibrary();
    render(
      <ArtContext.Provider value={lib}>
        <VisualTab p={p} club={roster.club} actions={actions} now={() => '2027-03-01T10:00:00Z'} />
      </ArtContext.Provider>,
    );
    await screen.findByRole('heading', { name: 'スロット' });
    expect(screen.getAllByText('なし（自動生成の肖像）')).toHaveLength(4);
    expect(screen.getByText(/成人女性/)).toBeTruthy();

    // A file that is not a picture stops at the check.
    const input = screen.getByLabelText('画像を追加') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, {
        target: { files: [new File([new TextEncoder().encode('GIF89a')], 'x.gif')] },
      });
    });
    await screen.findByText('PNG・JPEG・WebP のファイルではありません。');
    expect(screen.queryByRole('region', { name: '切り抜き編集' })).toBeNull();

    // A small transparent PNG: a warning, then the crop editor.
    await act(async () => {
      fireEvent.change(input, {
        target: { files: [new File([png(800, 1000) as Uint8Array<ArrayBuffer>], 'sophie.png')] },
      });
    });
    const editor = await screen.findByRole('region', { name: '切り抜き編集' });
    expect(screen.getByText(/短辺が800px/)).toBeTruthy();
    expect(screen.getByText(/背景が透過しています/)).toBeTruthy();
    const stage = within(editor).getByRole('application');
    // Mark the face, then move the card frame with the keyboard.
    fireEvent.click(within(editor).getByRole('radio', { name: 'カード（3:4）' }));
    fireEvent.keyDown(stage, { key: 'ArrowDown' });
    fireEvent.change(within(editor).getByRole('slider'), { target: { value: '50' } });
    expect(within(editor).getByText('ロースターの行')).toBeTruthy();
    fireEvent.click(within(editor).getByRole('button', { name: '保存' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    const slots = saved[0] as { slot: string; hash: string; crop: unknown; focal?: unknown }[];
    expect(slots.map((s) => s.slot)).toEqual(['MAIN', 'ICON', 'CARD']);
    expect(new Set(slots.map((s) => s.hash)).size).toBe(1);
    const card = slots[2]!.crop as { w: number; h: number };
    // 3:4 in pixels on an 800 × 1000 picture, half the largest size.
    expect((card.w * 800) / (card.h * 1000)).toBeCloseTo(0.75, 6);
    expect(card.h).toBeCloseTo(0.5, 2);
    await screen.findByText('✔ sophie.png');
    expect(screen.getAllByText('✔ MAINから切り抜き')).toHaveLength(2);

    // Import the same file again: stored once; then the history and the way back.
    fireEvent.click(screen.getByRole('button', { name: '履歴' }));
    const hist = await screen.findByRole('region', { name: '履歴' });
    expect(within(hist).getAllByText('使用中')).toHaveLength(3);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '自動生成に戻す' }));
    });
    await waitFor(() => expect(screen.getAllByText('なし（自動生成の肖像）')).toHaveLength(4));
    await act(async () => {
      fireEvent.click(within(hist).getAllByRole('button', { name: 'これを使う' })[0]!);
    });
    await waitFor(() => expect(screen.getAllByText('使用中').length).toBe(1));
  });

  it('a club that is not the user’s cannot be edited', async () => {
    const { run } = await newGame();
    const roster = (await run({ kind: 'roster' })).data;
    const base = (await run({ kind: 'visual', player: roster.players[0]!.id })).data;
    const data: VisualData = { ...base, editable: false };
    const actions: VisualActions = {
      load: async () => data,
      save: async () => data,
      restore: async () => data,
      clear: async () => data,
      saveAppearance: async () => data,
    };
    render(
      <VisualTab p={roster.players[0]!} club={roster.club} actions={actions} now={() => ''} />,
    );
    await screen.findByText(/編集できません/);
  });

  it('the team: the cards by default, filter chips that say what they are, the list with its sort button (T11-08, T12-14)', async () => {
    const { run } = await newGame();
    const roster = (await run({ kind: 'roster' })).data;
    const opened: [string, readonly string[]][] = [];
    const { container, unmount } = render(<Roster data={roster} onOpen={(id, order) => opened.push([id, order])} />);
    const section = container.querySelector('section.roster')!;
    expect(section.classList.contains('view-card')).toBe(true);
    const chips = screen.getByRole('group', { name: '表示する選手' });
    expect([...chips.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['全員', '主要キャラ', '攻撃', '守備']);
    expect(screen.queryByRole('button', { name: /^並べ替え/ })).toBeNull();
    // A main's affinity is one heart and the level (T16-01), not five hearts.
    const main = roster.players.find((p) => p.character?.main);
    if (main) {
      const badge = container.querySelector('.team-card.main .ds-bond-badge')!;
      expect(badge.getAttribute('aria-label')).toMatch(/^親密度 \d\/5$/);
      expect(badge.querySelectorAll('.icon')).toHaveLength(1);
      expect(container.querySelector('.team-card .ds-hearts')).toBeNull();
    }
    fireEvent.click(screen.getByRole('button', { name: '守備' }));
    fireEvent.click(container.querySelector('.team-card')!);
    // The order shown goes along for the detail's arrows: the defense only.
    expect(opened[0]![1].length).toBe(roster.players.filter((p) => ['DE', 'DT', 'OLB', 'ILB', 'CB', 'S'].includes(p.position)).length);
    expect(opened[0]![1][0]).toBe(opened[0]![0]);
    unmount();
    const list = render(<Roster data={roster} view="list" onOpen={() => {}} />);
    expect(list.container.querySelector('section.roster')!.classList.contains('view-list')).toBe(true);
    // Every player, no pages (T12-18: the screen scrolls).
    expect(list.container.querySelectorAll('.team-row')).toHaveLength(roster.players.length);
    expect(list.container.querySelector('.ds-pagenav')).toBeNull();
    expect(screen.getByRole('button', { name: /^並べ替え：ポジション順/ })).toBeTruthy();
  });
  it('the roster row shows the imported icon, or the portrait when the file is missing', async () => {
    const { run } = await newGame();
    const roster = (await run({ kind: 'roster' })).data;
    const lib = memoryArtLibrary();
    const asset = await lib.import('a.png', png(), '');
    const [first, ...rest] = roster.players;
    const data = {
      ...roster,
      players: [
        { ...first!, art: { ICON: { hash: asset.hash, crop: { x: 0, y: 0, w: 0.5, h: 0.375 } } } },
        { ...rest[0]!, art: { ICON: { hash: 'f'.repeat(64), crop: null } } },
        ...rest.slice(1),
      ],
    };
    const { container } = render(
      <ArtContext.Provider value={lib}>
        <Roster data={{ ...data, players: data.players.slice(0, 2) }} view="list" onOpen={() => {}} />
      </ArtContext.Provider>,
    );
    expect(container.querySelectorAll('.art-frame')).toHaveLength(1);
    const missing = container.querySelector('img.art-img') as HTMLImageElement;
    expect(missing).toBeTruthy();
    fireEvent.error(missing);
    expect(container.querySelector('img.art-img')).toBeNull();
    expect(container.querySelectorAll('.portrait-img').length).toBe(1);
  });
});
