/** T4-06: the free agents screen sends a sealed offer and withdraws it. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { FreeAgentsData } from '../ipc/protocol.ts';
import { FreeAgents } from './FreeAgents.tsx';

const data: FreeAgentsData = {
  turnCode: 'O3', bidding: true, space: 20, roster: 44, rosterMax: 60, maxYears: 5,
  players: [
    { id: 7, name: 'E Fort', position: 'CB', age: 27, ovr: 74, ask: 5.5, years: 3 },
    { id: 8, name: 'G Hale', position: 'S', age: 30, ovr: 68, ask: 2.1, years: 2, offer: { salary: 2.2, years: 2, guarantee: 50 } },
  ],
}; // prettier-ignore

describe('free agents screen (T4-06)', () => {
  it('sends a sealed offer at the ask and withdraws one', async () => {
    const onOffer = vi.fn(async () => undefined);
    const onWithdraw = vi.fn(async () => {});
    render(<FreeAgents data={data} onOffer={onOffer} onWithdraw={onWithdraw} />);
    expect(screen.getByText('$5.50M（3年）')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'オファー' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: '送る' }));
    await waitFor(() => expect(onOffer).toHaveBeenCalledWith(7, { salary: 5.5, years: 3, guarantee: 50 }));
    expect(await screen.findByText(/E Fortへのオファーを出しました/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '取り下げ' }));
    await waitFor(() => expect(onWithdraw).toHaveBeenCalledWith(8));
  });
});
