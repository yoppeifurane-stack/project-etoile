/** T12-13: the practice day's result — the band, the level, three numbers, rows four to a page, the rank-up rows, 全員を見る and 次へ. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AttrUp, GrowthUp } from '../ipc/protocol.ts';
import { PER_PAGE, PracticeResult, resultCounts } from './PracticeResult.tsx';

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset['motion'];
});

const a = (key: string, from: number, to: number, fromRank: string, toRank: string): AttrUp => ({ key, from, to, fromRank, toRank, trained: false });
const up = (playerId: number, ups: AttrUp[]): GrowthUp => ({
  playerId,
  name: `P ${playerId}`,
  position: 'QB',
  portrait: { seed: playerId, appearance: {} as never },
  ovrFrom: 60,
  ovrTo: 61,
  ups,
});
const club = { colors: { primary: '#123456', secondary: '#ffffff' } };
const ups = [
  up(1, [a('SAC', 58, 61, 'D', 'C'), a('MAC', 50, 51, 'D', 'D')]),
  up(2, [a('THP', 70, 71, 'B', 'B')]),
  ...Array.from({ length: 5 }, (_, i) => up(i + 3, [a('SPD', 40, 41, 'E', 'E')])),
];
// 2025-09-16 is a Tuesday.
const day = { dates: ['2025-09-16'], unit: 'PASS_GAME' as const, levelFrom: 3, levelTo: 4, stamina: 72 };

describe('the practice result (T12-13)', () => {
  it('the band, the level, the numbers; the rank-up row in gold with UP!; four to a page', () => {
    document.documentElement.dataset['motion'] = 'reduce';
    const close = vi.fn();
    render(<PracticeResult ups={ups} day={day} club={club} onClose={close} />);
    const panel = screen.getByRole('dialog', { name: /火曜日の練習\s*パスゲーム/ });
    expect(panel.querySelector('.result-level')!.textContent).toBe('練習レベル Lv3 → 4');
    expect([...panel.querySelectorAll('.result-nums dd')].map((d) => d.textContent)).toEqual(['8', '1', '72']);
    const rows = panel.querySelectorAll('.result-row');
    expect(rows).toHaveLength(PER_PAGE);
    expect(rows[0]!.classList.contains('rank-up')).toBe(true);
    expect(rows[0]!.textContent).toContain('58 → 61');
    expect(rows[0]!.textContent).toContain('▲3');
    expect(rows[0]!.querySelector('.ds-upstamp')).toBeTruthy();
    expect([...rows[0]!.querySelectorAll('.rank')].map((r) => r.textContent)).toEqual(['D', 'C']);
    expect(rows[1]!.classList.contains('rank-up')).toBe(false);
    expect(panel.querySelector('.result-rest')!.textContent).toBe('ほか3人');
    fireEvent.click(within(panel).getByRole('button', { name: '次のページ' }));
    expect(panel.querySelectorAll('.result-row')).toHaveLength(3);
    fireEvent.click(within(panel).getByRole('button', { name: /次へ/ }));
    expect(close).toHaveBeenCalled();
  });
  it('全員を見る opens the full list; without the day, the plain heading', () => {
    document.documentElement.dataset['motion'] = 'reduce';
    render(<PracticeResult ups={ups.slice(0, 2)} club={club} onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: '今日の練習の成果（2人）' })).toBeTruthy();
    expect(document.querySelector('.result-pager')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '全員を見る' }));
    expect(document.querySelectorAll('.growth-row')).toHaveLength(2);
  });
  it('the counts', () => {
    expect(resultCounts(ups)).toEqual({ abilities: 8, ranks: 1 });
  });
});
