/** T10-09: the match viewer on a portrait screen — one screen, this play or the commentary in a tab, the speeds at the foot. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { MatchStartData, PlayView } from '../ipc/protocol.ts';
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
    const tabs = within(view).getByRole('tablist', { name: 'ドライブ・このプレー・実況' });
    const [drive, play, log] = within(tabs).getAllByRole('tab');
    // T20-03: the drive first.
    expect(drive!.getAttribute('aria-selected')).toBe('true');
    expect(view.querySelector('.match-columns')!.classList.contains('pane-drive')).toBe(true);
    fireEvent.click(play!);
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
    expect(within(view).getByRole('region', { name: 'ドライブ' })).toBeTruthy();
  });
  it('T20-03: the scoreboard, the last result in big words, the drive and the momentum; no developer words', () => {
    portrait();
    const play = (no: number, x: Partial<PlayView>): PlayView => ({
      no, period: 2, clock: 300, offense: 'HOME', down: 1, distance: 10, ballOn: 25, drive: 3, kind: 'RUN', result: 'RUN', yards: 4,
      firstDown: false, score: { home: 7, away: 3 }, text: `play ${no}`, key: false, abilities: [], checks: [], factors: [], ...x,
    });
    const plays = [
      play(1, { offense: 'AWAY', drive: 2, ballOn: 40, kind: 'PUNT', result: 'PUNT' }),
      play(2, { ballOn: 25, yards: 12, firstDown: true, kind: 'PASS', result: 'COMPLETE' }),
      play(3, { ballOn: 37, down: 1, yards: 6 }),
      play(4, { ballOn: 43, down: 2, distance: 4, kind: 'PASS', result: 'INCOMPLETE', yards: 0, checks: [{ check: 'catch', p: 0.4 }], decisive: { check: 'catch', p: 0.4 } }),
      play(5, { ballOn: 43, down: 3, distance: 4, yards: 57, kind: 'PASS', result: 'COMPLETE', scoreType: 'TOUCHDOWN', highlight: 'SCORE', score: { home: 14, away: 3 } }),
    ];
    plays.push(play(6, { kind: 'KICKOFF', result: 'KICK_RETURN', drive: 4 }));
    // Every play, one by one at ×4, paused on the touchdown (the sixth would end the half).
    localStorage.setItem('etoile.watch', 'ALL');
    vi.useFakeTimers();
    try {
      render(<MatchViewer start={{ ...start, plays }} initialSpeed="fast" onFinish={async () => new Promise(() => {})} onClose={() => {}} />);
      for (let i = 0; i < 5; i++) act(() => vi.advanceTimersByTime(600));
    } finally {
      vi.useRealTimers();
      localStorage.removeItem('etoile.watch');
    }
    const view = screen.getByRole('region', { name: '試合観戦' });
    fireEvent.click(within(view).getByRole('button', { name: '一時停止' }));
    expect([...view.querySelectorAll('.sb-score')].map((e) => e.textContent)).toEqual(['14', '3']);
    expect(view.querySelector('.sb-clock')!.textContent).toBe('第2Q 5:00');
    const big = view.querySelector('.match-big')!;
    expect(big.textContent).toBe('タッチダウン！');
    expect(big.classList.contains('tone-gold')).toBe(true);
    const drive = within(view).getByRole('region', { name: 'ドライブ' });
    expect(drive.querySelector('.drive-head')!.textContent).toBe('HOMの攻撃 4プレー +75yd');
    expect(drive.querySelectorAll('.drive-plays li')).toHaveLength(4);
    const meter = within(drive).getByRole('meter', { name: '勢い' });
    expect(Number(meter.getAttribute('aria-valuenow'))).toBeGreaterThan(0);
    expect(view.textContent).not.toMatch(/確率の判定がありません|すべての判定/);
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
