/** T6-03: the day's bar. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { CalendarData } from '../ipc/protocol.ts';
import { DayBar } from './DayBar.tsx';

afterEach(cleanup);

const base: CalendarData = {
  date: '2027-09-14',
  slot: 'NIGHT',
  weekday: 1,
  place: 'LVE',
  away: false,
  time: 'night',
  weather: 'rain',
  temperature: 18,
  year: 2027,
  turnCode: 'W1',
  phase: 'REGULAR',
  kind: 'OFF',
  actionSlot: true,
  nextTurn: '2027-09-20',
  passGameDays: false,
};

describe('DayBar (T6-03)', () => {
  it('a night: the date, the six actions, 「次の予定へ」', () => {
    const onAdvance = vi.fn();
    const onNextStop = vi.fn();
    render(<DayBar data={base} busy={false} onAdvance={onAdvance} onNextStop={onNextStop} />);
    expect(screen.getByText('9月14日（火）')).toBeTruthy();
    expect(screen.getByText(/雨 18℃/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '会話' }));
    expect(onAdvance).toHaveBeenCalledWith('TALK');
    expect(screen.queryByRole('button', { name: '次へ' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '次の予定へ' }));
    expect(onNextStop).toHaveBeenCalled();
  });
  it('a practice day: no actions, a plain day on; the game of the day', () => {
    const onAdvance = vi.fn();
    render(
      <DayBar
        data={{ ...base, slot: 'DAY', kind: 'GAME', actionSlot: false, weekday: 6, date: '2027-09-19', game: { date: '2027-09-19', opponent: 'DEN', home: true, played: false, today: true } }}
        busy={false}
        onAdvance={onAdvance}
        onNextStop={() => {}}
      />,
    );
    expect(screen.getByText(/今日は DEN 戦/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '会話' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    expect(onAdvance).toHaveBeenCalledWith();
  });
});
