/** T12-13: the practice day's result — the band, the level, three numbers, rows four to a page, the rank-up rows, 全員を見る and 次へ. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AttrUp, GrowthUp } from '../ipc/protocol.ts';
import { PracticeResult, rankProgress, resultCounts } from './PracticeResult.tsx';
import { feelTier, feltLog, resetFelt } from '../ui/feel.ts';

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
  it('the band, the level, the numbers; the rank-up row in gold with UP!; every player, the panel scrolls (T12-18)', () => {
    document.documentElement.dataset['motion'] = 'reduce';
    const close = vi.fn();
    render(<PracticeResult ups={ups} day={day} club={club} onClose={close} />);
    const panel = screen.getByRole('dialog', { name: /火曜日の練習\s*パスゲーム/ });
    expect(panel.querySelector('.result-level')!.textContent).toBe('練習レベル Lv3 → 4');
    expect([...panel.querySelectorAll('.result-nums dd')].map((d) => d.textContent)).toEqual(['8', '1', '72']);
    const rows = panel.querySelectorAll('.result-row');
    expect(rows).toHaveLength(ups.length);
    expect(rows[0]!.classList.contains('rank-up')).toBe(true);
    // Each ability that rose (T19-05): its rise as an integer, its rank and the rank's progress bar.
    const stats = rows[0]!.querySelectorAll('.result-stat');
    expect(stats).toHaveLength(2);
    expect(stats[0]!.textContent).toContain('短距離精度');
    expect(stats[0]!.textContent).toContain('▲3');
    expect(stats[0]!.getAttribute('aria-label')).toContain('58 → 61');
    expect(stats[1]!.textContent).toContain('▲1');
    expect(rows[0]!.querySelectorAll('.result-rank-bar')).toHaveLength(2);
    expect(rows[0]!.textContent).not.toMatch(/\d\.\d/);
    expect(rows[0]!.querySelector('.ds-upstamp')).toBeTruthy();
    expect([...rows[0]!.querySelectorAll('.rank')].map((r) => r.textContent)).toEqual(['C', 'D']);
    expect(rows[1]!.classList.contains('rank-up')).toBe(false);
    expect(panel.querySelector('.result-pager')).toBeNull();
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
  it('a rank up is felt at the medium tier; the tailwind’s rise on the band (T19-05)', () => {
    document.documentElement.dataset['motion'] = 'reduce';
    resetFelt();
    render(<PracticeResult ups={ups} day={{ ...day, tailwind: { pct: 10, ups: 4 } }} club={club} onClose={() => {}} />);
    expect(feltLog().map((f) => f.event)).toContain('rank_up');
    expect(feelTier('rank_up')).toBe('MEDIUM');
    expect(document.querySelector('.result-tailwind')!.textContent).toContain('追い風 ▲4');
    cleanup();
    resetFelt();
    render(<PracticeResult ups={ups.slice(1)} day={day} club={club} onClose={() => {}} />);
    expect(feltLog().map((f) => f.event)).not.toContain('rank_up');
    expect(document.querySelector('.result-tailwind')).toBeNull();
  });
  it('the rank’s progress: 0 at the band’s floor, toward the next rank', () => {
    expect(rankProgress(70)).toBe(0);
    expect(rankProgress(75)).toBe(0.5);
    expect(rankProgress(95)).toBe(1);
  });
  it('the counts', () => {
    expect(resultCounts(ups)).toEqual({ abilities: 8, ranks: 1 });
  });
});
