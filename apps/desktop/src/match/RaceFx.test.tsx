/** T12-06: the race screen — the moments (touchdown, sack, interception), an ability's cut-in, the key-play commentary and the MVP. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { MatchFinishData, MatchMvp, MatchStartData, PlayView } from '../ipc/protocol.ts';
import { currentSe } from '../stage/audio.ts';
import { MatchViewer } from './MatchViewer.tsx';

// The halftime panel's plan fields are the gameplan screen's (tested there).
vi.mock('../tactics/Gameplan.tsx', () => ({ PlanFields: () => null, adviceText: () => '', applyAdvice: (p: unknown) => p, coverageLine: () => '', familyLine: () => '' }));
import { FX_MS, MvpCard, RaceFx, flashOf, momentSound, mvpLine, raceMoment } from './RaceFx.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete document.documentElement.dataset['motion'];
});

const club = (abbr: string) => ({ abbr, name: abbr, colors: { primary: '#123456', secondary: '#ffffff' } });
const play = (no: number, over: Partial<PlayView> = {}): PlayView => ({
  no,
  period: 1,
  clock: 900 - no * 30,
  offense: 'HOME',
  down: 1,
  distance: 10,
  ballOn: 30,
  drive: 1,
  kind: 'RUN',
  result: 'RUN',
  yards: 3,
  firstDown: false,
  score: { home: 0, away: 0 },
  text: `play ${no}`,
  key: false,
  abilities: [],
  checks: [],
  factors: [],
  ...over,
});
const ability = { nameJa: '剛腕', rarity: 'ELITE', description: '長いパス', player: 'A Bell', playerId: 'P7' };
const face = { portrait: { seed: 7, appearance: {} as never } };
const clubs = { HOME: club('HOM'), AWAY: club('AWY') } as never;

describe('the moments (T12-06)', () => {
  it('a touchdown, an interception and a sack; the scorer or the defense; none on a jump', () => {
    expect(flashOf(play(1, { scoreType: 'TOUCHDOWN' }))).toBe('TOUCHDOWN');
    expect(flashOf(play(1, { result: 'INTERCEPTION' }))).toBe('INTERCEPTION');
    expect(flashOf(play(1, { result: 'SACK' }))).toBe('SACK');
    expect(flashOf(play(1))).toBeNull();
    const plays = [play(1), play(2, { result: 'SACK' }), play(3), play(4, { scoreType: 'TOUCHDOWN' }), play(5), play(6), play(7), play(8)];
    expect(raceMoment(plays, 0, 3)).toMatchObject({ key: 2, flash: 'SACK', side: 'AWAY' });
    expect(raceMoment(plays, 3, 5)).toMatchObject({ key: 4, flash: 'TOUCHDOWN', side: 'HOME' });
    expect(raceMoment(plays, 0, 8)).toBeNull();
    expect(raceMoment(plays, 4, 6)).toBeNull();
    expect(raceMoment([play(1, { abilities: [ability] })], 0, 1)).toMatchObject({ flash: null, side: 'HOME', ability });
  });

  it('the sounds: the user\'s touchdown is the scene\'s jingle; the rest here', () => {
    expect(momentSound({ key: 1, flash: 'TOUCHDOWN', side: 'HOME' }, 'HOME')).toBeNull();
    expect(momentSound({ key: 1, flash: 'TOUCHDOWN', side: 'AWAY' }, 'HOME')).toBe('touchdown');
    expect(momentSound({ key: 1, flash: 'SACK', side: 'AWAY' }, 'HOME')).toBe('sack');
    expect(momentSound({ key: 1, flash: 'INTERCEPTION', side: 'HOME' }, 'HOME')).toBe('intercept');
    expect(momentSound({ key: 1, flash: null, side: 'HOME', ability }, 'HOME')).toBe('cutin');
  });

  it('the band and the cut-in (face, name, rarity), gone after a while; reduced motion: the band only', () => {
    vi.useFakeTimers();
    const done = vi.fn();
    const { container, unmount } = render(<RaceFx moment={{ key: 1, flash: 'SACK', side: 'AWAY', ability }} faces={{ P7: face }} clubs={clubs} userSide="HOME" onDone={done} />);
    expect(container.querySelector('.race-flash')!.textContent).toBe('SACK!');
    const cut = screen.getByRole('button', { name: 'A Bell：剛腕（閉じる）' });
    expect(cut.classList.contains('ability-ELITE')).toBe(true);
    expect(cut.querySelector('.portrait, svg, img')).toBeTruthy();
    expect(currentSe()).toBe('sack');
    act(() => vi.advanceTimersByTime(FX_MS));
    expect(done).toHaveBeenCalledTimes(1);
    unmount();
    document.documentElement.dataset['motion'] = 'reduce';
    const still = render(<RaceFx moment={{ key: 2, flash: 'SACK', side: 'AWAY', ability }} faces={{ P7: face }} clubs={clubs} userSide="HOME" onDone={() => {}} />);
    expect(still.container.querySelector('.race-flash')).toBeNull();
    expect(still.container.querySelector('.race-cutin')!.textContent).toContain('剛腕');
    expect(still.container.querySelector('.race-cutin .portrait')).toBeNull();
  });
});

const mvp: MatchMvp = { playerId: 7, name: 'A Bell', position: 'QB', side: 'HOME', kind: 'PASS', line: { pass_cmp: 22, pass_att: 31, pass_yds: 284, pass_td: 2, pass_int: 0 }, ...face };

describe('the MVP (T12-06)', () => {
  it('her picture, name, numbers and a line', () => {
    expect(mvpLine(mvp)).toBe('パス 22/31 284yd 2TD 0INT');
    render(<MvpCard mvp={mvp} club={club('HOM')} />);
    expect(screen.getByText('MVP')).toBeTruthy();
    expect(screen.getByText('A Bell')).toBeTruthy();
    expect(screen.getByText('パス 22/31 284yd 2TD 0INT')).toBeTruthy();
    expect(screen.getByText(/^「.+」$/)).toBeTruthy();
  });
});

describe('the race screen (T12-06)', () => {
  it('the latest key play under the field; the commentary key plays only, all behind the toggle; the MVP at the end', async () => {
    const plays = [play(1, { text: 'ショート', key: false }), play(2, { text: 'ロングパス成功', key: true, highlight: 'MAIN' }), play(3, { text: 'ラン2ヤード' })];
    const start = { plays, halftime: { plan: {}, players: [], oppPlayers: [], oppOffense: { runPct: 40 }, oppDefense: { blitzPct: 20 }, ownFamilies: [], tired: [], advice: [] }, home: club('HOM'), away: club('AWY'), userSide: 'HOME', faces: {}, coverages: {} } as unknown as MatchStartData;
    const finish: MatchFinishData = { plays: [], final: { home: 7, away: 3 }, overtime: false, others: [], mvp };
    render(<MatchViewer start={start} initialSpeed="end" onFinish={async () => finish} onClose={() => {}} />);
    const view = screen.getByRole('region', { name: '試合観戦' });
    expect(view.querySelector('.match-headline .play-text')!.textContent).toBe('ロングパス成功');
    const log = within(view).getByRole('region', { name: '実況' });
    expect(within(log).getByText('ロングパス成功')).toBeTruthy();
    expect(within(log).queryByText('ラン2ヤード')).toBeNull();
    fireEvent.click(within(log).getByRole('button', { name: '全プレー' }));
    expect(within(log).getByText('ラン2ヤード')).toBeTruthy();
    fireEvent.click(await within(view).findByRole('button', { name: '後半へ' }));
    expect(await within(view).findByText('MVP')).toBeTruthy();
    expect(within(view).getByText('パス 22/31 284yd 2TD 0INT')).toBeTruthy();
  });
});

describe('見どころ観戦 (T20-02)', () => {
  const plays = [play(1, { text: 'ショート' }), play(2, { text: 'ラン5' }), play(3, { text: 'タッチダウン', highlight: 'SCORE' }), play(4, { text: 'パンと' })];
  const start = { plays, halftime: { plan: {}, players: [], oppPlayers: [], oppOffense: { runPct: 40 }, oppDefense: { blitzPct: 20 }, ownFamilies: [], tired: [], advice: [] }, home: club('HOM'), away: club('AWY'), userSide: 'HOME', faces: {}, coverages: {} } as unknown as MatchStartData;
  const finish: MatchFinishData = { plays: [], final: { home: 7, away: 0 }, overtime: false, others: [] };
  afterEach(() => localStorage.clear());

  it('the default: from one highlight to the next, the plays between folded into a line', async () => {
    localStorage.clear();
    vi.useFakeTimers();
    render(<MatchViewer start={start} onFinish={async () => finish} onClose={() => {}} />);
    const log = within(screen.getByRole('region', { name: '試合観戦' })).getByRole('region', { name: '実況' });
    await act(async () => {
      vi.advanceTimersByTime(2600);
    });
    // One step: past the two plays before the touchdown, to it.
    expect(within(log).getByText('タッチダウン')).toBeTruthy();
    expect(within(log).queryByText('ラン5')).toBeNull();
    expect(within(log).getByText('（2プレー）')).toBeTruthy();
  });
  it('every play, kept for the next game; the result only opens at the end', async () => {
    localStorage.clear();
    const a = render(<MatchViewer start={start} initialSpeed="end" onFinish={async () => finish} onClose={() => {}} />);
    fireEvent.click(within(a.container).getByRole('button', { name: '全プレー' }));
    expect(localStorage.getItem('etoile.watch')).toBe('ALL');
    a.unmount();
    vi.useFakeTimers();
    render(<MatchViewer start={start} onFinish={async () => finish} onClose={() => {}} />);
    const log = within(screen.getByRole('region', { name: '試合観戦' })).getByRole('region', { name: '実況' });
    await act(async () => {
      vi.advanceTimersByTime(2600);
    });
    expect(within(log).getByText('ショート')).toBeTruthy();
    expect(within(log).queryByText('タッチダウン')).toBeNull();
    cleanup();
    vi.useRealTimers();
    localStorage.setItem('etoile.watch', 'RESULT');
    render(<MatchViewer start={start} onFinish={async () => finish} onClose={() => {}} />);
    expect(await screen.findByRole('button', { name: '後半へ' })).toBeTruthy();
  });
});

describe("a main character's cut-in (T20-04)", () => {
  const star = { playerId: 'P7', name: 'Amélie' };
  it('her big play is a moment; her picture for the feel file’s time, then gone', () => {
    vi.useFakeTimers();
    const m = raceMoment([play(1, { kind: 'PASS', result: 'COMPLETE', yards: 40, star })], 0, 1)!;
    expect(m.star).toEqual(star);
    render(<RaceFx moment={m} faces={{ P7: face }} clubs={clubs} userSide="HOME" onDone={() => {}} />);
    expect(screen.getByRole('img', { name: 'Amélieのビッグプレー' })).toBeTruthy();
    act(() => vi.advanceTimersByTime(800));
    expect(screen.queryByRole('img', { name: 'Amélieのビッグプレー' })).toBeNull();
  });
  it('the opponent’s ace (T22-03): her own cut-in, tagged, in her club', () => {
    const m = raceMoment([play(1, { kind: 'PASS', result: 'COMPLETE', yards: 40, star: { ...star, name: 'ルアナ', rival: true } })], 0, 1)!;
    render(<RaceFx moment={m} faces={{ P7: face }} clubs={clubs} userSide="HOME" onDone={() => {}} />);
    const cut = screen.getByRole('img', { name: '相手のエース ルアナのビッグプレー' });
    expect(cut.classList.contains('rival')).toBe(true);
    expect(cut.textContent).toContain('相手のエース');
  });
  it('none with reduced motion', () => {
    document.documentElement.dataset['motion'] = 'reduce';
    const m = raceMoment([play(1, { scoreType: 'TOUCHDOWN', star })], 0, 1)!;
    render(<RaceFx moment={m} faces={{ P7: face }} clubs={clubs} userSide="HOME" onDone={() => {}} />);
    expect(screen.queryByRole('img', { name: 'Amélieのビッグプレー' })).toBeNull();
  });
  it("a main MVP says her own line", () => {
    const mvp = { playerId: 7, name: 'Amélie B', position: 'QB', side: 'HOME', kind: 'PASS', line: {}, main: true, say: 'みんなで取ったMVPです。', ...face } as MatchMvp;
    render(<MvpCard mvp={mvp} club={club('HOM')} />);
    expect(screen.getByText('「みんなで取ったMVPです。」')).toBeTruthy();
  });
});
