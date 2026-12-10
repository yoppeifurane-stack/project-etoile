/** T8-02: the data transfer screen (ADR-012) over a fake transfer folder. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DataTransfer } from './DataTransfer.tsx';
import { choose, pickerValue } from '../ui/testControls.ts';
import { stampOf, type TransferApi, type TransferFile } from './api.ts';
import type { SaveStore, SlotInfo } from '../save-slots/store.ts';
import { isIOS, isMobile } from '../platform.ts';

afterEach(cleanup);

const store = (slots: SlotInfo[]): SaveStore =>
  ({ list: async () => slots }) as unknown as SaveStore;

function fakeApi(files: TransferFile[]) {
  const calls: string[] = [];
  const api: TransferApi = {
    info: async () => ({ dir: '/data/transfer', files: [...files] }),
    exportArt: async (stamp) => {
      calls.push(`art ${stamp}`);
      const file = { name: `etoile-art-${stamp}.zip`, kind: 'art' as const, bytes: 3 * 1024 * 1024 };
      files.push(file);
      return { file, missing: 1 };
    },
    exportSave: async (slot, stamp) => {
      calls.push(`save ${slot} ${stamp}`);
      return { file: { name: `etoile-save-${slot}-${stamp}.etoile`, kind: 'save', bytes: 100 } };
    },
    exportLearning: async (stamp) => {
      calls.push(`learning ${stamp}`);
      return { file: { name: `etoile-learning-${stamp}.db`, kind: 'learning', bytes: 100 } };
    },
    receive: async (name, bytes) => {
      calls.push(`receive ${name} ${bytes.length}`);
      const file = { name, kind: 'save' as const, bytes: bytes.length };
      files.push(file);
      return file;
    },
    importArt: async (name) => {
      calls.push(`import art ${name}`);
      return { added: 2, known: 1, presets: 1, templates: 0, study: 1, training: 3, clear: 2, skipped: ['faces/tiny.png: too small'] };
    },
    importSave: async (name, slot) => void calls.push(`import save ${name} ${slot}`),
    importLearning: async (name) => void calls.push(`import learning ${name}`),
    read: async () => new Uint8Array(),
    remove: async (name) => void calls.push(`remove ${name}`),
  };
  return { api, calls };
}

const at = () => new Date(2026, 11, 5, 9, 3, 7);

describe('DataTransfer (T8-02)', () => {
  it('stamps file names with the local time', () => {
    expect(stampOf(at())).toBe('20261205-090307');
  });

  it('exports the pictures, learning.db and a save into the folder', async () => {
    const { api, calls } = fakeApi([]);
    render(<DataTransfer api={api} store={store([{ slot: 'manual-2', team: 'Boston Stars', year: 2027 }])} onBack={() => {}} now={at} />);
    expect(await screen.findByText('/data/transfer')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'キャラ画像をまとめて zip に' }));
    expect((await screen.findByRole('status')).textContent).toContain('etoile-art-20261205-090307.zip（3.0 MB）');
    expect(screen.getByRole('status').textContent).toContain('見つからない画像 1 枚');
    fireEvent.click(screen.getByRole('button', { name: '学習の記録（learning.db）' }));
    await screen.findByText(/etoile-learning-20261205-090307\.db/);
    await waitFor(() => expect(pickerValue('書き出すセーブ')).toContain('Boston Stars'));
    fireEvent.click(screen.getByRole('button', { name: 'このセーブを書き出す' }));
    await screen.findByText(/etoile-save-manual-2/);
    expect(calls).toEqual(['art 20261205-090307', 'learning 20261205-090307', 'save manual-2 20261205-090307']);
  });

  it('reads files of the folder: pictures at once, a save and learning.db after a confirmation when they replace something', async () => {
    const files: TransferFile[] = [
      { name: 'etoile-art-1.zip', kind: 'art', bytes: 10 },
      { name: 'mine.etoile', kind: 'save', bytes: 10 },
      { name: 'etoile-learning-1.db', kind: 'learning', bytes: 10 },
      { name: 'notes.txt', kind: 'other', bytes: 10 },
    ];
    const { api, calls } = fakeApi(files);
    render(<DataTransfer api={api} store={store([{ slot: 'manual-1', team: 'Boston Stars', year: 2027 }])} onBack={() => {}} now={at} />);
    await screen.findByText('mine.etoile');
    const row = (name: string) => screen.getByText(name).closest('li')!;
    const button = (name: string, label: string | RegExp) =>
      [...row(name).querySelectorAll('button')].find((b) => (typeof label === 'string' ? b.textContent === label : label.test(b.textContent ?? '')))!;
    expect(button('notes.txt', '読み込む')).toBeUndefined();

    fireEvent.click(button('etoile-art-1.zip', '読み込む'));
    expect((await screen.findByRole('status')).textContent).toContain('新しく 2 枚、もうあった 1 枚');
    expect(screen.getByRole('status').textContent).toContain('faces/tiny.png');
    // T24-01: the training photos and the clear images are counted apart from the study photos.
    expect(screen.getByRole('status').textContent).toContain('勉強会の写真 1 枚。 トレーニングの写真 3 枚。 クリア画像 2 枚。');

    // The first empty slot is offered; choosing a used one asks first.
    // T12-16: the files are row cards; the slot from a picker's sheet.
    expect(row('mine.etoile').classList.contains('ds-rowcard')).toBe(true);
    expect(document.querySelector('.transfer select')).toBeNull();
    await waitFor(() => expect(pickerValue('mine.etoile を入れるスロット')).toBe('スロット 2（空き）'));
    choose('mine.etoile を入れるスロット', /^スロット 1（/);
    expect(pickerValue('mine.etoile を入れるスロット')).toContain('Boston Stars');
    fireEvent.click(button('mine.etoile', '読み込む'));
    expect(calls.some((c) => c.startsWith('import save'))).toBe(false);
    expect(screen.getByText(/「.bak」として1つ残ります/)).toBeTruthy();
    fireEvent.click(button('mine.etoile', '上書きして読み込む'));
    expect((await screen.findByRole('status')).textContent).toContain('スロット 1 に入れました');

    fireEvent.click(button('etoile-learning-1.db', '読み込む'));
    expect(calls.some((c) => c.startsWith('import learning'))).toBe(false);
    fireEvent.click(button('etoile-learning-1.db', '置き換えて読み込む'));
    await screen.findByText('学習の記録を置き換えました。');
    expect(calls.filter((c) => c.startsWith('import'))).toEqual([
      'import art etoile-art-1.zip',
      'import save mine.etoile manual-1',
      'import learning etoile-learning-1.db',
    ]);
  });

  it('copies a picked file into the folder', async () => {
    const { api, calls } = fakeApi([]);
    render(<DataTransfer api={api} store={store([])} onBack={() => {}} now={at} />);
    await screen.findByText('受け渡しのフォルダは空です。');
    const file = new File([new Uint8Array([1, 2, 3])], 'from-mac.etoile');
    // jsdom's File has no arrayBuffer (the WebViews do).
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new Uint8Array([1, 2, 3]).buffer });
    fireEvent.change(screen.getByTestId('transfer-picker'), { target: { files: [file] } });
    expect((await screen.findByRole('status')).textContent).toContain('from-mac.etoile を受け渡しのフォルダに入れました');
    expect(calls).toEqual(['receive from-mac.etoile 3']);
    expect(await screen.findByText('from-mac.etoile')).toBeTruthy();
  });

  it('says the browser preview has no transfer folder', () => {
    const back = vi.fn();
    render(<DataTransfer api={undefined} store={store([])} onBack={back} />);
    expect(screen.getByText(/ブラウザ版では使えません/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '戻る' }));
    expect(back).toHaveBeenCalled();
  });
});

describe('platform (T8-02)', () => {
  it('tells the iPhone, an iPad in desktop mode, Android and the desktop apart', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
    expect(isIOS({ userAgent: iphone })).toBe(true);
    expect(isIOS({ userAgent: mac, maxTouchPoints: 5 })).toBe(true);
    expect(isIOS({ userAgent: mac, maxTouchPoints: 0 })).toBe(false);
    expect(isMobile({ userAgent: 'Mozilla/5.0 (Linux; Android 14)' })).toBe(true);
    expect(isMobile({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })).toBe(false);
  });
});
