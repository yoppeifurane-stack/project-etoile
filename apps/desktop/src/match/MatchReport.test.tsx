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

describe('the match result on the shared parts (T12-16)', () => {
  const play = {
    no: 12, period: 2, clock: 75, offense: 'HOME', down: 3, distance: 4, ballOn: 40, drive: 3, kind: 'PASS', result: 'COMPLETE',
    yards: 22, firstDown: true, score: { home: 7, away: 0 }, text: 'A deep pass', key: true, abilities: [], checks: [], factors: [], epa: 2.4,
  }; // prettier-ignore
  const drive = { no: 1, side: 'HOME', startPeriod: 1, startClock: 900, startBallOn: 25, endBallOn: 100, plays: 8, yards: 75, timeSec: 245, result: 'TD' };
  const full = { ...data, drives: [drive], keyPlays: [play] } as unknown as MatchReportData;

  it('the team statistics, the drives and the key plays are row cards, not tables', () => {
    render(<MatchReport data={full} onBack={() => {}} />);
    expect(document.querySelector('table, details')).toBeNull();
    const stats = screen.getByRole('region', { name: 'チーム統計' }).querySelectorAll('.ds-rowcard');
    expect(stats).toHaveLength(14);
    // each row: the label first, then both teams' numbers, labelled
    expect(stats[0]!.querySelector('.lg-name')!.textContent).toBe('得点');
    expect([...stats[0]!.querySelectorAll('.lg-item')].map((x) => x.textContent)).toEqual(['MIN 21', 'LVE 23']);
    const d = screen.getByRole('region', { name: 'ドライブチャート' }).querySelectorAll('.ds-rowcard');
    expect(d).toHaveLength(1);
    expect(d[0]!.textContent).toContain('#1');
    expect(d[0]!.textContent).toContain('1Q 15:00');
    expect(d[0]!.textContent).toContain('ヤード 75');
    expect(d[0]!.textContent).toContain('4:05');
    expect(d[0]!.querySelector('[role=img]')!.getAttribute('aria-label')).toBe('自陣ゴールから 25yd → 100yd');
  });

  it('a key play opens its 「なぜ？」 with a button', () => {
    render(<MatchReport data={full} onBack={() => {}} />);
    const open = screen.getByRole('button', { name: /A deep pass/ });
    expect(open.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('.this-play')).toBeNull();
    fireEvent.click(open);
    expect(open.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('.this-play')).toBeTruthy();
    fireEvent.click(open);
    expect(document.querySelector('.this-play')).toBeNull();
  });

  it('the back button', () => {
    const back = vi.fn();
    render(<MatchReport data={full} onBack={back} />);
    fireEvent.click(screen.getByRole('button', { name: '日程に戻る' }));
    expect(back).toHaveBeenCalled();
  });
});
