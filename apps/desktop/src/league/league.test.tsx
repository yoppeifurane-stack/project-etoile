/** T4-13: the league and history screens. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ClubPlayersData, HistoryData, LeagueData } from '../ipc/protocol.ts';
import { League } from './League.tsx';
import { History } from '../history/History.tsx';
import { choose, pickerValue } from '../ui/testControls.ts';

const colors = { primary: '#123456', secondary: '#ffffff' };
const club = (abbr: string, name: string) => ({ abbr, name, colors });
const line = (abbr: string, name: string, place: number, user = false) => ({
  ...club(abbr, name), wins: 10 - place, losses: 7 + place - 10 + 3, ties: 0, pointsFor: 300, pointsAgainst: 280, place, user,
  conference: 'C1', division: 'D1', divisionName: 'North', ...(place === 1 ? { seed: 2 } : {}),
}); // prettier-ignore
const league: LeagueData = {
  year: 2027,
  standings: [line('LVE', 'Lyon Vents', 2, true), line('ABC', 'Alpha Bees', 1)],
  leaders: [{ stat: 'pass_yds', rows: [{ name: 'Ann Lee', team: 'ABC', position: 'QB', value: 4012 }] }],
  trades: [],
};
const players: ClubPlayersData = {
  club: club('ABC', 'Alpha Bees'),
  mode: 'REBUILD',
  style: 'DRAFT',
  front: 'A',
  players: [{ id: 7, name: 'Kim Roe', position: 'WR', age: 25, ovrLow: 72, ovrHigh: 80, abilities: ['RARE'] }],
};
const history: HistoryData = {
  timeline: [
    { year: 2027, current: false, record: { wins: 4, losses: 13, ties: 0 }, place: 4, goal: { tier: 'WINS3', result: 'MET' }, chapters: [{ id: 'OPENING', n: 1 }, { id: 'FIRST_WIN', n: 2 }], memorials: [{ kind: 'CHAPTER', hash: 'a'.repeat(64) }, { kind: 'FIRST_WIN' }], mvp: { name: 'Eva Martin', position: 'QB' } },
    { year: 2028, current: true, record: { wins: 2, losses: 1, ties: 0 }, goal: { tier: 'WINNING' }, chapters: [], memorials: [] },
  ],
  clubs: [club('LVE', 'Lyon Vents'), club('ABC', 'Alpha Bees')],
  club: club('LVE', 'Lyon Vents'),
  seasons: [
    { year: 2017, wins: 12, losses: 5, ties: 0, pointsFor: 400, pointsAgainst: 300, place: 1, playoff: 'CHAMPION', generated: true },
    { year: 2027, wins: 8, losses: 9, ties: 0, pointsFor: 350, pointsAgainst: 360, place: 3, generated: false },
  ],
  almanac: [{ year: 2017, generated: true, champion: club('LVE', 'Lyon Vents'), runnerUp: club('ABC', 'Alpha Bees'), awards: [{ type: 'MVP', name: 'Ann Lee', position: 'QB', team: 'ABC' }] }],
  records: [{ scope: 'SEASON', stat: 'rush_yds', value: 1900, name: 'Joy Park', team: 'LVE', year: 2019 }],
  hallOfFame: [{ name: 'Old Star', position: 'DE', team: 'LVE', year: 2020, value: 31, generated: true }],
  draft: [],
}; // prettier-ignore

afterEach(cleanup);

describe('league screen (T4-13)', () => {
  it('shows standings, leaders and another club as a band', async () => {
    const onClub = vi.fn(async () => players);
    render(<League data={league} onClub={onClub} />);
    expect(screen.getByText('North')).toBeTruthy();
    // T12-16: row cards, no table; the user's club marked, the seed as a chip.
    expect(document.querySelector('table')).toBeNull();
    const rows = screen.getByRole('list', { name: 'North' }).querySelectorAll('.ds-rowcard');
    expect([...rows].map((r) => r.querySelector('.lg-name')!.textContent!.trim())).toEqual(['Alpha Bees', 'Lyon Vents']);
    expect(rows[0]!.textContent).toContain('第2シード');
    expect(rows[1]!.classList.contains('mine')).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: '成績上位' }));
    const leader = screen.getByRole('list', { name: 'パス獲得ヤード' }).querySelector('.ds-rowcard')!;
    expect(leader.querySelector('.lg-name')!.textContent).toBe('Ann Lee');
    expect(leader.textContent).toContain('ABC・QB');
    expect(leader.querySelector('.lg-value')!.textContent).toBe('4012');
    fireEvent.click(screen.getByRole('tab', { name: '他球団' }));
    expect(document.querySelector('select')).toBeNull();
    choose('球団', 'Alpha Bees');
    await waitFor(() => expect(screen.getByText('72〜80')).toBeTruthy());
    expect(pickerValue('球団')).toBe('Alpha Bees');
    expect(screen.getByText(/方針：再建\s+球団の色：ドラフト重視\s+フロントの評価：A/)).toBeTruthy();
    expect(onClub).toHaveBeenCalledWith('ABC');
  });
});

describe('the club walk (T19-03)', () => {
  it('a row a year, the oldest first: the record, the goal and its result, the chapters, the pictures, the MVP', () => {
    render(<History data={history} onClub={vi.fn()} />);
    const rows = [...screen.getByRole('list', { name: '歩み' }).querySelectorAll('.tl-year')];
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual(['2027年', '2028年']);
    const first = rows[0]!.textContent!;
    expect(first).toContain('4勝13敗');
    expect(first).toContain('地区順位 4位');
    expect(first).toContain('目標 3勝達成');
    expect(first).toContain('第1章 最弱の新球団');
    expect(first).toContain('第2章 初勝利');
    expect(first).toContain('記念絵 物語の章🖼・初勝利');
    expect(first).toContain('MVP Eva Martin・QB');
    expect(rows[1]!.classList.contains('current')).toBe(true);
    expect(rows[1]!.textContent).toContain('今季');
    expect(rows[1]!.textContent).toContain('目標 勝ち越し挑戦中');
  });
});

describe('history screen (T4-13)', () => {
  it('shows the club seasons with generated years, the almanac, records and the hall', () => {
    const onClub = vi.fn();
    render(<History data={history} onClub={onClub} />);
    // T19-03: the club's walk is the first tab.
    expect(screen.getByRole('tab', { name: '歩み' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: '球団史' }));
    expect(screen.getAllByText('生成').length).toBeGreaterThan(0);
    expect(screen.getByText('優勝')).toBeTruthy();
    // T12-16: a picker instead of the pull-down; row cards instead of the tables.
    expect(document.querySelector('select, table')).toBeNull();
    expect(pickerValue('球団')).toBe('Lyon Vents');
    choose('球団', 'Alpha Bees');
    expect(onClub).toHaveBeenCalledWith('ABC');
    expect(screen.getByRole('list', { name: '球団史' }).querySelectorAll('.ds-rowcard')).toHaveLength(2);
    fireEvent.click(screen.getByRole('tab', { name: 'リーグ年鑑' }));
    expect(screen.getByText('MVP：Ann Lee（QB・ABC）')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '記録' }));
    expect(screen.getByText('ラン獲得ヤード')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '殿堂' }));
    expect(screen.getByText('Old Star')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '歴代ドラフト' }));
    expect(screen.getByText('このセーブのドラフトはまだありません。')).toBeTruthy();
  });
});
