/** T6-07: the album and the recollection (docs/02 §11.12). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AlbumData } from '../ipc/protocol.ts';
import { Album } from './Album.tsx';
import { choose, pickerButton, pickerValue } from '../ui/testControls.ts';

afterEach(cleanup);

const data: AlbumData = {
  characters: [
    { id: 'eva', name: 'エヴァ', pictures: [{ hash: 'h1', variant: '', kind: 'STAGE', date: '2027-02-22' }], events: [] },
    {
      id: 'sophie',
      name: 'ソフィー',
      pictures: [
        { hash: 'h2', variant: 'CASUAL', kind: 'STAGE', date: '2027-02-23' },
        { hash: 'h3', variant: '', kind: 'MEMORIAL', date: '2028-02-10' },
      ],
      events: [{ id: 'sophie_talk_01', date: '2027-02-24', times: 1, title: 'リヨンの話' }],
    },
  ],
};

describe('Album (T6-07)', () => {
  it('the pictures by character, opened whole; the events read, to read back', () => {
    const onReplay = vi.fn();
    render(<Album data={data} onReplay={onReplay} />);
    expect(screen.getAllByRole('button', { name: /の絵（/ })).toHaveLength(3);
    // Whose, from one picker (T11-03, a sheet since T12-16); the count in a big number.
    expect(document.querySelector('.album select')).toBeNull();
    expect(pickerValue('キャラクター')).toBe('全員');
    fireEvent.click(pickerButton('キャラクター'));
    expect(within(screen.getByRole('radiogroup', { name: 'キャラクター' })).getByRole('radio', { name: 'ソフィー（2）' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }));
    expect(document.querySelector('.album-count .big-num')!.textContent).toBe('3');
    choose('キャラクター', 'ソフィー');
    expect(document.querySelector('.album-count .big-num')!.textContent).toBe('2');
    const pics = screen.getAllByRole('button', { name: /の絵（/ });
    expect(pics).toHaveLength(2);
    expect(within(pics[1]!).getByText(/記念絵/)).toBeTruthy();
    fireEvent.click(pics[0]!);
    // Full screen (T9-10): the album's pictures one after another.
    expect(screen.getByRole('dialog', { name: /全画面/ })).toBeTruthy();
    expect(screen.getByText('1 / 2')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('2 / 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: '回想' }));
    expect(screen.getByText('リヨンの話')).toBeTruthy();
    // The events as row cards (T12-16): the title first, whose as a chip.
    const row = screen.getByText('リヨンの話').closest('li.ds-rowcard')!;
    expect(row.querySelector('.ds-chip-static')!.textContent).toBe('ソフィー');
    fireEvent.click(screen.getByRole('button', { name: '読み返す' }));
    expect(onReplay).toHaveBeenCalledWith('sophie_talk_01');
    choose('キャラクター', 'エヴァ');
    expect(screen.getByText('まだ読んだイベントはありません。')).toBeTruthy();
  });
  it('an empty album shows locked cards waiting to be filled (T11-03)', () => {
    render(<Album data={{ characters: [{ id: 'eva', name: 'エヴァ', pictures: [], events: [] }] }} />);
    expect(document.querySelectorAll('.album-locked-card')).toHaveLength(3);
    expect(screen.getByText(/まだ絵はありません/)).toBeTruthy();
  });
});
