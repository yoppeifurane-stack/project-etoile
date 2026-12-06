/** T10-02: the one-screen parts — Pager, PagedFlow, Tabs, Sheet, PagedText (ADR-015). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Pager, rowsThatFit } from './Pager.tsx';
import { PagedFlow, PageBar } from './PagedFlow.tsx';
import { Tabs } from './Tabs.tsx';
import { Sheet } from './Sheet.tsx';
import { PagedText } from './PagedText.tsx';

afterEach(cleanup);
const items = Array.from({ length: 7 }, (_, i) => `row ${i + 1}`);

describe('rowsThatFit', () => {
  it('the rows a height holds, with the gap; at least one; none when nothing is measured', () => {
    expect(rowsThatFit(500, 48, 6)).toBe(9);
    expect(rowsThatFit(30, 48)).toBe(1);
    expect(rowsThatFit(0, 48)).toBe(0);
  });
});

describe('Pager', () => {
  it('on the desktop every row, no page bar', () => {
    render(<Pager items={items} keyOf={(x) => x} render={(x) => <span>{x}</span>} />);
    expect(screen.getAllByText(/^row /)).toHaveLength(7);
    expect(screen.queryByRole('group', { name: 'ページ送り' })).toBeNull();
  });

  it('paged: a page of rows, 「1/3」, ＜ ＞, ←→ and a swipe', () => {
    render(<Pager items={items} keyOf={(x) => x} render={(x) => <span>{x}</span>} paged fallback={3} label="一覧" />);
    expect(screen.getAllByText(/^row /).map((e) => e.textContent)).toEqual(['row 1', 'row 2', 'row 3']);
    expect(screen.getByText('1 / 3')).toBeTruthy();
    expect((screen.getByRole('button', { name: '前のページ' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '次のページ' }));
    expect(screen.getByText('row 4')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getAllByText(/^row /).map((e) => e.textContent)).toEqual(['row 7']);
    expect((screen.getByRole('button', { name: '次のページ' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByText('2 / 3')).toBeTruthy();
  });

  it('an empty list shows what it is given', () => {
    render(<Pager items={[]} keyOf={(x: string) => x} render={(x) => x} empty={<p>なし</p>} />);
    expect(screen.getByText('なし')).toBeTruthy();
  });
});

describe('PageBar and PagedFlow', () => {
  it('no bar for one page; the bar turns pages', () => {
    const onPage = vi.fn();
    const { rerender } = render(<PageBar page={0} pages={1} onPage={onPage} />);
    expect(screen.queryByRole('group')).toBeNull();
    rerender(<PageBar page={1} pages={4} onPage={onPage} />);
    expect(screen.getByText('2 / 4')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '前のページ' }));
    expect(onPage).toHaveBeenCalledWith(0);
  });

  it('the flow holds its content (off on the desktop: nothing is added around it)', () => {
    render(
      <PagedFlow enabled={false}>
        <p>本文</p>
      </PagedFlow>,
    );
    expect(screen.getByText('本文').closest('.paged-flow.off')).toBeTruthy();
  });

  it('PagedText: the paragraphs in a flow', () => {
    render(<PagedText paragraphs={['一', '二']} />);
    expect(screen.getByText('二').closest('.paged-text')).toBeTruthy();
  });
});

describe('Tabs and Sheet', () => {
  it('tabs say which is chosen and change', () => {
    const onChange = vi.fn();
    render(<Tabs tabs={[{ id: 'a', label: '概要' }, { id: 'b', label: '能力' }]} value="a" onChange={onChange} label="選手" />);
    expect(screen.getByRole('tab', { name: '概要' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: '能力' }));
    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('a sheet: a dialog with its title over the body; ✕ and Esc close it', () => {
    const onClose = vi.fn();
    render(
      <Sheet title="詳細" onClose={onClose}>
        <p>中身</p>
      </Sheet>,
    );
    expect(screen.getByRole('dialog', { name: '詳細' }).textContent).toContain('中身');
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
