/**
 * The match result on a portrait screen (ADR-015, T10-04): in tabs instead of one long page.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MatchReport } from './MatchReport.tsx';
import type { MatchReportData } from '../ipc/protocol.ts';

const club = (abbr: string) => ({ abbr, name: abbr, colors: { primary: '#123', secondary: '#fff' } });
const zero = Object.fromEntries(
  ['firstDowns', 'plays', 'totalYards', 'passYards', 'rushYards', 'thirdConv', 'thirdAtt', 'fourthConv', 'fourthAtt', 'rzTd', 'rzAtt', 'turnovers', 'penalties', 'sacksAllowed', 'topSec', 'epa'].map((k) => [k, 0]),
);
const data = {
  id: 1,
  turnCode: 'W01',
  home: club('LVE'),
  away: club('MIN'),
  userSide: 'HOME',
  score: { home: 23, away: 21 },
  overtime: false,
  teams: { HOME: { ...zero, points: 23 }, AWAY: { ...zero, points: 21 } },
  players: [],
  drives: [],
  keyPlays: [],
  abilities: [],
  reasons: [],
  reasonsFor: 'HOME',
} as unknown as MatchReportData;

const portrait = (on: boolean) =>
  vi.spyOn(globalThis, 'matchMedia' as never).mockImplementation((() => ({ matches: on, addEventListener() {}, removeEventListener() {} })) as never);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the match result (T10-04)', () => {
  it('a wide screen shows everything and no tabs', () => {
    render(<MatchReport data={data} onBack={() => {}} />);
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByRole('region', { name: 'チーム統計' })).toBeTruthy();
    expect(screen.getByRole('region', { name: '能力の発動' })).toBeTruthy();
  });
  it('a portrait screen shows one tab at a time', () => {
    portrait(true);
    render(<MatchReport data={data} onBack={() => {}} />);
    expect(screen.getAllByRole('tab').map((x) => x.textContent)).toEqual(['勝因・敗因', '成績', 'ドライブ', 'キープレー']);
    expect(screen.queryByRole('region', { name: 'チーム統計' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: '成績' }));
    expect(screen.getByRole('region', { name: 'チーム統計' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'キープレー' }));
    expect(screen.getByRole('region', { name: '能力の発動' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'チーム統計' })).toBeNull();
  });
});
