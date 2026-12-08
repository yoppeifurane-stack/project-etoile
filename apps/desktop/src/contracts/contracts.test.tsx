/** T4-05: the contracts screen (summary, talks, release). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Answer } from '@etoile/core';
import type { ContractsData } from '../ipc/protocol.ts';
import { Contracts } from './Contracts.tsx';

const data: ContractsData = {
  year: 2028, turnCode: 'O1', cap: 164.8, floor: 140.08, payroll: 120.5, dead: 2, space: 42.3,
  talksOpen: true, maxYears: 5, roster: { n: 47, max: 60, practice: 1, practiceMax: 6, practiceAge: 25 },
  players: [
    { id: 1, name: 'A Bell', position: 'QB', age: 28, ovr: 82, salary: 9, practice: false, yearsLeft: 0, guarantee: 30, type: 'STANDARD', dead: { now: 0, next: 0 }, ask: 18.5, canTalk: true, round: 0 },
    { id: 2, name: 'C Dore', position: 'WR', age: 25, ovr: 70, salary: 4, practice: false, yearsLeft: 3, guarantee: 50, type: 'STANDARD', dead: { now: 3, next: 3 } },
    { id: 3, name: 'E Fay', position: 'CB', age: 22, ovr: 61, salary: 6, practice: false, option: 7.2, yearsLeft: 0, guarantee: 100, type: 'ROOKIE', dead: { now: 0, next: 0 } },
    { id: 4, name: 'G Hart', position: 'S', age: 23, ovr: 58, salary: 0.8, practice: true, yearsLeft: 3, guarantee: 100, type: 'ROOKIE', dead: { now: 0.8, next: 0.8 } },
  ],
}; // prettier-ignore

afterEach(cleanup);

describe('contracts screen (T4-05)', () => {
  it('shows the cap, sends an offer, shows the counter, and releases', async () => {
    const counter: Answer = { kind: 'COUNTER', score: 0.9, counter: { salary: 17.9, years: 3, guarantee: 50 } };
    const onOffer = vi.fn(async () => counter);
    const onRelease = vi.fn(async () => {});
    render(<Contracts data={data} onOffer={onOffer} onRelease={onRelease} />);
    expect(screen.getByText('$42.30M')).toBeTruthy();
    // Row cards (T12-16), no table.
    expect(document.querySelector('table, select')).toBeNull();
    expect(screen.getByRole('list', { name: 'ロースター' }).querySelectorAll('.ds-rowcard')).toHaveLength(4);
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

describe('practice squad and the fifth-year option (T4-09)', () => {
  it('moves players between the roster and the practice squad; takes the option', async () => {
    const onPractice = vi.fn(async () => {});
    const onOption = vi.fn(async () => {});
    render(<Contracts data={data} onOffer={vi.fn()} onRelease={vi.fn()} onPractice={onPractice} onOption={onOption} />);
    expect(screen.getByText('47/60人・育成1/6')).toBeTruthy(); // one line on a phone (T16-03)
    fireEvent.click(screen.getByRole('button', { name: 'ロースターへ' }));
    await waitFor(() => expect(onPractice).toHaveBeenCalledWith(4, false));
    fireEvent.click(screen.getAllByRole('button', { name: '育成枠へ' })[1]!);
    await waitFor(() => expect(onPractice).toHaveBeenCalledWith(3, true));
    fireEvent.click(screen.getByRole('button', { name: '5年目オプション（$7.20M・1年）' }));
    await waitFor(() => expect(onOption).toHaveBeenCalledWith(3));
    expect(await screen.findByText('E Fayの5年目オプションを使いました。')).toBeTruthy();
  });
});
