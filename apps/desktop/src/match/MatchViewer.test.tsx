/** T10-09: the match viewer on a portrait screen — one screen, this play or the commentary in a tab, the speeds at the foot. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { MatchStartData } from '../ipc/protocol.ts';
import { PORTRAIT_QUERY } from '../ui/media.ts';
import { MatchViewer, playTag } from './MatchViewer.tsx';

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
  it('portrait: the score big, a tab for this play or the commentary, the pace ×1 ×2 ×4, the pause and 「結果だけ見る」 (T12-15)', () => {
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
    // T12-15: the pace ×1 ×2 ×4, the pause round, 「結果だけ見る」.
    expect(within(speeds).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim())).toEqual(['×1', '×2', '×4', '一時停止', '結果だけ見る']);
    const pause = within(speeds).getByRole('button', { name: '一時停止' });
    expect(pause.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(pause);
    expect(within(speeds).getByRole('button', { name: '×1' }).getAttribute('aria-pressed')).toBe('true');
  });
  it('the desktop: both columns, no tabs', () => {
    render(<MatchViewer start={start} initialSpeed="pause" onFinish={async () => ({}) as never} onClose={() => {}} />);
    const view = screen.getByRole('region', { name: '試合観戦' });
    expect(view.classList.contains('match-one')).toBe(false);
    expect(within(view).queryByRole('tablist')).toBeNull();
    expect(within(view).getByRole('region', { name: '実況' })).toBeTruthy();
    expect(within(view).getByRole('region', { name: 'このプレー' })).toBeTruthy();
  });
  it("a play card's tag (T12-15): a score or a turnover first, then the kind", () => {
    const p = (x: Partial<{ kind: string; result: string; scoreType: string; turnover: string }>) => playTag({ kind: 'RUN', result: 'RUN', ...x });
    expect(p({ kind: 'PASS', result: 'COMPLETE', scoreType: 'TOUCHDOWN' })).toBe('TD');
    expect(p({ kind: 'PASS', result: 'INTERCEPTION', turnover: 'INT' })).toBe('INT');
    expect(p({ result: 'FUMBLE', turnover: 'FUMBLE' })).toBe('FUMBLE');
    expect(p({ kind: 'PASS', result: 'SACK' })).toBe('SACK');
    expect(p({ result: 'PENALTY_DEFENSE' })).toBe('PENALTY');
    expect(p({})).toBe('RUN');
    expect(p({ kind: 'FIELD_GOAL', result: 'FG_GOOD', scoreType: 'FIELD_GOAL' })).toBe('FIELD_GOAL');
    expect(p({ kind: 'KICKOFF', result: 'KICK_RETURN' })).toBe('KICKOFF');
    expect(p({ kind: 'KNEEL', result: 'KNEEL' })).toBe('OTHER');
  });
});
