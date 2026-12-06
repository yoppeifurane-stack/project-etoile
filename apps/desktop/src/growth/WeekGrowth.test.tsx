/** T10-08: 「今週の成長」 — rows coming in, a tap for all, the next to close; the rank's change; the special training's mark; the list kept short. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AttrUp, GrowthUp } from '../ipc/protocol.ts';
import { MAX_PLAYERS, ROW_MS, WeekGrowth, pickGrowth } from './WeekGrowth.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete document.documentElement.dataset['motion'];
});

const a = (key: string, from: number, to: number, fromRank: string, toRank: string, trained = false): AttrUp => ({ key, from, to, fromRank, toRank, trained });
const up = (playerId: number, ups: AttrUp[]): GrowthUp => ({
  playerId,
  name: `P ${playerId}`,
  position: 'QB',
  portrait: { seed: playerId, appearance: {} as never },
  ovrFrom: 60,
  ovrTo: 61,
  ups,
});
const ups = [
  up(1, [a('SAC', 59, 61, 'D', 'C', true), a('MAC', 50, 51, 'D', 'D', true), a('DAC', 40, 41, 'E', 'E'), a('SPD', 69, 70, 'C', 'B'), a('ACC', 1, 2, 'G', 'G'), a('AGI', 1, 2, 'G', 'G'), a('STR', 1, 2, 'G', 'G')]),
  up(2, [a('THP', 70, 71, 'B', 'B')]),
];
const club = { colors: { primary: '#123456', secondary: '#ffffff' } };

describe('the week\'s growth (T10-08)', () => {
  it('rows come in one after another; a tap shows all, the next closes', () => {
    vi.useFakeTimers();
    const close = vi.fn();
    render(<WeekGrowth ups={ups} club={club} onClose={close} />);
    const sheet = screen.getByRole('dialog', { name: '今週の成長（2人）' });
    expect(sheet.querySelectorAll('.growth-row')).toHaveLength(0);
    act(() => vi.advanceTimersByTime(ROW_MS));
    expect(sheet.querySelectorAll('.growth-row')).toHaveLength(1);
    fireEvent.click(within(sheet).getByRole('button', { name: 'まとめて見る' }));
    const rows = sheet.querySelectorAll('.growth-row');
    expect(rows).toHaveLength(2);
    // the biggest rise in full: the rank's change D → C, the values, ▲, UP!, the training's mark
    const top = rows[0]!.querySelector('.growth-stat')!;
    expect([...top.querySelectorAll('.rank')].map((r) => r.textContent)).toEqual(['D', 'C']);
    expect(top.querySelector('.growth-from')!.textContent).toBe('59');
    expect(top.querySelector('.growth-to')!.textContent).toBe('61');
    expect(top.querySelector('.delta-up')!.textContent).toBe('▲+2');
    expect(top.textContent).toContain('特訓');
    expect(top.textContent).toContain('短距離精度');
    expect(top.querySelector('.icon-target')).toBeTruthy();
    expect(rows[0]!.textContent).toContain('UP!');
    // T12-16: the shared parts — the face in its ring, the UP! stamp, a row card, the main button.
    expect(rows[0]!.querySelector('.ds-face')).toBeTruthy();
    expect(rows[0]!.querySelector('.ds-upstamp')).toBeTruthy();
    expect(rows[0]!.classList.contains('ds-rowcard')).toBe(true);
    expect(within(sheet).getByRole('button', { name: 'OK' }).classList.contains('ds-btn')).toBe(true);
    expect(rows[0]!.textContent).toContain('OVR 60→61');
    // the next four as chips (a rank's change shown, the trained one marked), the rest counted
    const chips = rows[0]!.querySelectorAll('.growth-chip');
    expect(chips).toHaveLength(4);
    expect(chips[0]!.classList.contains('trained')).toBe(true);
    expect(chips[2]!.querySelector('.rank')!.textContent).toBe('B');
    expect(rows[0]!.querySelector('.growth-more')!.textContent).toBe('ほか2');
    // the same rank: one badge, no mark
    expect(rows[1]!.querySelectorAll('.rank')).toHaveLength(1);
    expect(rows[1]!.textContent).not.toContain('特訓');
    fireEvent.click(within(sheet).getByRole('button', { name: 'OK' }));
    expect(close).toHaveBeenCalled();
  });
  it('reduced motion: everything at once', () => {
    document.documentElement.dataset['motion'] = 'reduce';
    render(<WeekGrowth ups={ups} club={club} onClose={() => {}} />);
    expect(document.querySelectorAll('.growth-row')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'OK' })).toBeTruthy();
  });
  it('a long week: the first players, any trained one after them, the rest counted', () => {
    document.documentElement.dataset['motion'] = 'reduce';
    const many = Array.from({ length: 30 }, (_, i) => up(i + 1, [a('SPD', 50, 51, 'D', 'D', i === 20)]));
    expect(pickGrowth(many).map((u) => u.playerId)).toEqual([...Array.from({ length: MAX_PLAYERS }, (_, i) => i + 1), 21]);
    render(<WeekGrowth ups={many} club={club} onClose={() => {}} />);
    expect(document.querySelectorAll('.growth-row')).toHaveLength(MAX_PLAYERS + 1);
    expect(document.querySelector('.growth-rest')!.textContent).toBe(`ほか${30 - MAX_PLAYERS - 1}人も成長しました`);
  });

  it('a practice day\'s results under their own heading (T12-05)', () => {
    document.documentElement.dataset['motion'] = 'reduce';
    render(<WeekGrowth day ups={ups} club={club} onClose={() => {}} />);
    const sheet = screen.getByRole('dialog', { name: '今日の練習の成果（2人）' });
    expect(sheet.querySelectorAll('.growth-row')).toHaveLength(2);
  });
});
