/** T4-06: the free agents screen sends a sealed offer and withdraws it. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { FreeAgentsData } from '../ipc/protocol.ts';
import { FreeAgents } from './FreeAgents.tsx';

const data: FreeAgentsData = {
  turnCode: 'O3', bidding: true, space: 20, roster: 44, rosterMax: 60, maxYears: 5,
  players: [
    { id: 7, name: 'E Fort', position: 'CB', age: 27, ovr: 74, ask: 5.5, years: 3 },
    { id: 8, name: 'G Hale', position: 'S', age: 30, ovr: 68, ask: 2.1, years: 2, offer: { salary: 2.2, years: 2, guarantee: 50 } },
  ],
}; // prettier-ignore

afterEach(cleanup);

describe('free agents screen (T4-06)', () => {
  it('sends a sealed offer at the ask and withdraws one', async () => {
    const onOffer = vi.fn(async () => undefined);
    const onWithdraw = vi.fn(async () => {});
    render(<FreeAgents data={data} onOffer={onOffer} onWithdraw={onWithdraw} />);
    expect(screen.getByText('$5.5M・3年')).toBeTruthy();
    // Pressed, the row opens its offer.
    fireEvent.click(screen.getByText('E Fort'));
    fireEvent.click(screen.getByRole('button', { name: '送る' }));
    await waitFor(() => expect(onOffer).toHaveBeenCalledWith(7, { salary: 5.5, years: 3, guarantee: 50 }));
    expect(await screen.findByText(/E Fortへのオファーを出しました/)).toBeTruthy();
    fireEvent.click(screen.getByText('G Hale'));
    fireEvent.click(screen.getByRole('button', { name: '取り下げ' }));
    await waitFor(() => expect(onWithdraw).toHaveBeenCalledWith(8));
  });

  it('row cards, and the years on a switch (T12-16)', async () => {
    const onOffer = vi.fn(async () => undefined);
    render(<FreeAgents data={data} onOffer={onOffer} onWithdraw={vi.fn()} />);
    expect(document.querySelector('table, select')).toBeNull();
    expect(screen.getByRole('list', { name: 'フリーエージェント' }).querySelectorAll('.ds-rowcard')).toHaveLength(2);
    fireEvent.click(screen.getByText('E Fort'));
    const years = screen.getByRole('radiogroup', { name: '年数' });
    expect(within(years).getByRole('radio', { name: '3年' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(years).getByRole('radio', { name: '4年' }));
    fireEvent.click(screen.getByRole('button', { name: '送る' }));
    await waitFor(() => expect(onOffer).toHaveBeenCalledWith(7, { salary: 5.5, years: 4, guarantee: 50 }));
  });
});
