/** T10-09: the match viewer on a portrait screen — one screen, this play or the commentary in a tab, the speeds at the foot. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { MatchStartData } from '../ipc/protocol.ts';
import { PORTRAIT_QUERY } from '../ui/media.ts';
import { MatchViewer } from './MatchViewer.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const club = (abbr: string) => ({ abbr, colors: { primary: '#123456', secondary: '#ffffff' } });
// One play, paused before it: the viewer is in the first half with nothing shown yet.
const start = { plays: [{}], halftime: { plan: {} }, home: club('HOM'), away: club('AWY'), userSide: 'HOME' } as unknown as MatchStartData;

const portrait = () =>
  vi.spyOn(globalThis, 'matchMedia' as never).mockImplementation(((q: string) => ({ matches: q === PORTRAIT_QUERY, addEventListener() {}, removeEventListener() {} })) as never);

describe('the match viewer (T10-09)', () => {
  it('portrait: the score big, a tab for this play or the commentary, the five speeds with icons', () => {
    portrait();
    render(<MatchViewer start={start} initialSpeed="pause" onFinish={async () => ({}) as never} onClose={() => {}} />);
    const view = screen.getByRole('region', { name: '試合観戦' });
    expect(view.classList.contains('match-one')).toBe(true);
    expect([...view.querySelectorAll('.sb-score')].map((e) => e.textContent)).toEqual(['0', '0']);
    const tabs = within(view).getByRole('tablist', { name: 'このプレーと実況' });
    const [play, log] = within(tabs).getAllByRole('tab');
    expect(play!.getAttribute('aria-selected')).toBe('true');
    expect(view.querySelector('.match-columns')!.classList.contains('pane-play')).toBe(true);
    fireEvent.click(log!);
    expect(view.querySelector('.match-columns')!.classList.contains('pane-log')).toBe(true);
    const speeds = within(view).getByRole('group', { name: '表示速度' });
    expect(within(speeds).getAllByRole('button').map((b) => b.textContent)).toEqual(['通常', '4倍', 'キープレー', '結果まで', '停止']);
    expect(speeds.querySelectorAll('svg.icon')).toHaveLength(5);
    expect(within(speeds).getByRole('button', { name: '停止' }).getAttribute('aria-pressed')).toBe('true');
  });
  it('the desktop: both columns, no tabs', () => {
    render(<MatchViewer start={start} initialSpeed="pause" onFinish={async () => ({}) as never} onClose={() => {}} />);
    const view = screen.getByRole('region', { name: '試合観戦' });
    expect(view.classList.contains('match-one')).toBe(false);
    expect(within(view).queryByRole('tablist')).toBeNull();
    expect(within(view).getByRole('region', { name: '実況' })).toBeTruthy();
    expect(within(view).getByRole('region', { name: 'このプレー' })).toBeTruthy();
  });
});
