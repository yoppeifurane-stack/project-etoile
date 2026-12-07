/** T12-16: the dashboard on the shared parts — toggles for the things to do, the division as row cards, the buttons. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { DashboardData } from '../ipc/protocol.ts';
import { Dashboard } from './Dashboard.tsx';
import { isOn, toggleSwitch } from '../ui/testControls.ts';

afterEach(cleanup);

const colors = { primary: '#123456', secondary: '#ffffff' };
const line = (abbr: string, name: string, place: number, user = false) => ({
  abbr, name, colors, wins: 4 - place, losses: place, ties: 0, pointsFor: 100 + place, pointsAgainst: 90 + place, place, user,
}); // prettier-ignore
const data: DashboardData = {
  year: 2027,
  turnCode: 'W03',
  user: { abbr: 'LVE', name: 'Las Vegas Comets', colors, divisionName: 'Lune West', wins: 2, losses: 1, ties: 0, place: 2, tsi: 51.2, players: 46 },
  nextMatch: { turnCode: 'W03', venue: 'HOME', opponent: { abbr: 'ABC', name: 'Alpha Bees', colors, tsi: 49.8 }, winPct: 55, thisTurn: true },
  division: [line('ABC', 'Alpha Bees', 1), line('LVE', 'Las Vegas Comets', 2, true), line('MIN', 'Minot Owls', 3)],
  canAdvance: false,
  awards: [{ type: 'MVP', year: 2026, rank: 1, team: 'LVE', playerName: 'Ann Lee', position: 'QB', value: 1 }],
  news: [],
};

describe('the dashboard (T12-16)', () => {
  it('the things to do are toggles, not checkboxes', () => {
    render(<Dashboard data={data} />);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(isOn('デプスチャートを確認する')).toBe(false);
    fireEvent.click(toggleSwitch('デプスチャートを確認する'));
    expect(isOn('デプスチャートを確認する')).toBe(true);
    expect(isOn('ゲームプランを確認する')).toBe(false);
    fireEvent.click(toggleSwitch('デプスチャートを確認する'));
    expect(isOn('デプスチャートを確認する')).toBe(false);
  });

  it('the division as row cards, the user\'s club marked; every number labelled', () => {
    render(<Dashboard data={data} />);
    expect(document.querySelector('table')).toBeNull();
    const rows = screen.getByRole('region', { name: '順位（Lune West）' }).querySelectorAll('.ds-rowcard');
    expect(rows).toHaveLength(3);
    expect(rows[1]!.classList.contains('mine')).toBe(true);
    expect(rows[1]!.querySelector('.lg-name')!.textContent).toContain('Las Vegas Comets');
    expect([...rows[1]!.querySelectorAll('.lg-item')].map((x) => x.textContent)).toEqual(['勝敗 2-2', '得点 102', '失点 92']);
    expect(screen.getByRole('region', { name: '表彰' }).textContent).toContain('Ann Lee（QB・LVE）');
  });

  it('watch and auto-play are the shared buttons', () => {
    const watch = vi.fn();
    const advance = vi.fn();
    render(<Dashboard data={data} onWatch={watch} onAdvance={advance} />);
    fireEvent.click(screen.getByRole('button', { name: '観戦する' }));
    fireEvent.click(screen.getByRole('button', { name: '試合を自動で進める' }));
    expect(watch).toHaveBeenCalled();
    expect(advance).toHaveBeenCalledWith(true);
    expect(screen.getByRole('button', { name: '観戦する' }).classList.contains('ds-btn')).toBe(true);
  });

  it('the expansion news: Europe\'s first club for Paris, the old wording for an old save (T14-08)', () => {
    const news = (firstInEurope: boolean) => ({
      ...data,
      news: [{ id: 1, kind: 'EXPANSION' as const, turnCode: 'O1', departed: 'Baltimore Lamplighters', club: { abbr: 'PCE', name: 'Paris Charles-de-Gaulle Étoile', colors }, picks: 0, firstInEurope, user: true as const }],
    });
    render(<Dashboard data={news(true)} />);
    expect(document.body.textContent).toContain('ヨーロッパ初の球団 Paris Charles-de-Gaulle Étoile');
    cleanup();
    render(<Dashboard data={news(false)} />);
    expect(document.body.textContent).toContain('拡張球団 Paris Charles-de-Gaulle Étoile が加盟。全員20歳');
    expect(document.body.textContent).not.toContain('ヨーロッパ');
  });

  it("the team's five ranks are here (T12-17: off the home)", () => {
    render(<Dashboard data={data} ranks={[{ key: 'OFF', value: 72, rank: 'B' }, { key: 'TACTICS', value: 81, rank: 'A' }]} />);
    const list = screen.getByRole('list', { name: 'チームの力' });
    expect([...list.querySelectorAll('li')].map((li) => li.getAttribute('aria-label'))).toEqual(['攻撃 B（72）', '戦術理解 A（81）']);
  });
});
