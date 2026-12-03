/** T4-05: the contracts screen (summary, talks, release). */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Answer } from '@etoile/core';
import type { ContractsData } from '../ipc/protocol.ts';
import { Contracts } from './Contracts.tsx';

const data: ContractsData = {
  year: 2028, turnCode: 'O1', cap: 164.8, floor: 140.08, payroll: 120.5, dead: 2, space: 42.3,
  talksOpen: true, maxYears: 5,
  players: [
    { id: 1, name: 'A Bell', position: 'QB', age: 28, ovr: 82, salary: 9, yearsLeft: 0, guarantee: 30, type: 'STANDARD', dead: { now: 0, next: 0 }, ask: 18.5, canTalk: true, round: 0 },
    { id: 2, name: 'C Dore', position: 'WR', age: 25, ovr: 70, salary: 4, yearsLeft: 3, guarantee: 50, type: 'STANDARD', dead: { now: 3, next: 3 } },
  ],
}; // prettier-ignore

describe('contracts screen (T4-05)', () => {
  it('shows the cap, sends an offer, shows the counter, and releases', async () => {
    const counter: Answer = { kind: 'COUNTER', score: 0.9, counter: { salary: 17.9, years: 3, guarantee: 50 } };
    const onOffer = vi.fn(async () => counter);
    const onRelease = vi.fn(async () => {});
    render(<Contracts data={data} onOffer={onOffer} onRelease={onRelease} />);
    expect(screen.getByText('$42.30M')).toBeTruthy();
    expect(screen.getByText('要求 $18.50M')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '交渉' }));
    fireEvent.change(screen.getByLabelText('年俸（$M）'), { target: { value: '16' } });
    fireEvent.click(screen.getByRole('button', { name: 'オファー' }));
    await waitFor(() => expect(onOffer).toHaveBeenCalledWith(1, { salary: 16, years: 2, guarantee: 50 }));
    expect(await screen.findByText('A Bellの逆提案：$17.90M・3年・保証50%')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: '放出' })[1]!);
    expect(screen.getByText('デッドキャップ：今季 $3.00M・来季 $3.00M')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: '放出' })[1]!);
    await waitFor(() => expect(onRelease).toHaveBeenCalledWith(2));
  });
});
