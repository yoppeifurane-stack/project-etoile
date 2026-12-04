/** T4-13: the league and history screens. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ClubPlayersData, HistoryData, LeagueData } from '../ipc/protocol.ts';
import { League } from './League.tsx';
import { History } from '../history/History.tsx';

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
    fireEvent.click(screen.getByRole('tab', { name: '成績上位' }));
    expect(screen.getByText('Ann Lee（ABC・QB） 4012')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '他球団' }));
    fireEvent.change(screen.getByLabelText('球団'), { target: { value: 'ABC' } });
    await waitFor(() => expect(screen.getByText('72〜80')).toBeTruthy());
    expect(screen.getByText(/方針：再建\s+球団の色：ドラフト重視\s+フロントの評価：A/)).toBeTruthy();
    expect(onClub).toHaveBeenCalledWith('ABC');
  });
});

describe('history screen (T4-13)', () => {
  it('shows the club seasons with generated years, the almanac, records and the hall', () => {
    const onClub = vi.fn();
    render(<History data={history} onClub={onClub} />);
    expect(screen.getAllByText('生成').length).toBeGreaterThan(0);
    expect(screen.getByText('優勝')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('球団'), { target: { value: 'ABC' } });
    expect(onClub).toHaveBeenCalledWith('ABC');
    fireEvent.click(screen.getByRole('tab', { name: 'リーグ年鑑' }));
    expect(screen.getByText('MVP：Ann Lee（QB・ABC）')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '記録' }));
    expect(screen.getByText('ラン獲得ヤード')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '殿堂' }));
    expect(screen.getByText('Old Star')).toBeTruthy();
  });
});
