/** T12-16: the schedule as row cards (the week, the opponent, the result as a chip, a button to the result). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ScheduleData } from '../ipc/protocol.ts';
import { Schedule } from './Schedule.tsx';

afterEach(cleanup);

const club = (abbr: string, name: string) => ({ abbr, name, colors: { primary: '#123456', secondary: '#ffffff' } });
const data: ScheduleData = {
  games: [
    { id: 1, turnCode: 'W01', venue: 'HOME', opponent: club('ABC', 'Alpha Bees'), status: 'FINAL', score: { own: 24, opp: 17 } },
    { id: 2, turnCode: 'W02', venue: 'AWAY', opponent: club('MIN', 'Minot Owls'), status: 'FINAL', score: { own: 10, opp: 13 } },
    { id: 3, turnCode: 'W03', venue: 'HOME', opponent: club('BOS', 'Boston Ink'), status: 'SCHEDULED' },
  ],
};

describe('the schedule (T12-16)', () => {
  it('a row card a game, no table; a played game opens its result', () => {
    const open = vi.fn();
    render(<Schedule data={data} onOpen={open} />);
    expect(document.querySelector('table')).toBeNull();
    const rows = screen.getByRole('list', { name: '日程と結果' }).querySelectorAll('.ds-rowcard');
    expect(rows).toHaveLength(3);
    expect(rows[0]!.querySelector('.lg-name')!.textContent).toBe('vs Alpha Bees');
    expect(rows[0]!.querySelector('.sched-result')!.textContent).toBe('○ 24-17');
    expect(rows[1]!.querySelector('.lg-name')!.textContent).toBe('@ Minot Owls');
    expect(rows[1]!.querySelector('.sched-result.loss')!.textContent).toBe('● 10-13');
    expect(rows[2]!.textContent).toContain('未定');
    expect(screen.getAllByRole('button', { name: '結果を見る' })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: '結果を見る' })[1]!);
    expect(open).toHaveBeenCalledWith(2);
  });
});
