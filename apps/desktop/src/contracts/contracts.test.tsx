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
    // Money to $0.1M (きまり5); the cap's other figures behind 「？」.
    expect(screen.getByText('$42.3M')).toBeTruthy();
    expect(screen.queryByText('$164.8M')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '契約の説明' }));
    expect(screen.getByText('$164.8M')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }));
    // Row cards (T12-16), no table.
    expect(document.querySelector('table, select')).toBeNull();
    // Grouped by the contract's end; only the first group starts open (T21-07).
    expect(screen.getByRole('button', { name: /来季以降も契約/ }).getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelectorAll('.ds-rowcard')).toHaveLength(2);
    expect(screen.getByText('要求 $18.5M')).toBeTruthy();
    // A row's actions show when it is pressed.
    expect(screen.queryByRole('button', { name: '交渉' })).toBeNull();
    fireEvent.click(screen.getByText('A Bell'));
    fireEvent.click(screen.getByRole('button', { name: '交渉' }));
    fireEvent.change(screen.getByLabelText('年俸（$M）'), { target: { value: '16' } });
    fireEvent.click(screen.getByRole('button', { name: 'オファー' }));
    await waitFor(() => expect(onOffer).toHaveBeenCalledWith(1, { salary: 16, years: 2, guarantee: 50 }));
    expect(await screen.findByText('A Bellの逆提案：$17.9M・3年・保証50%')).toBeTruthy();
    fireEvent.click(screen.getByText('来季以降も契約'));
    fireEvent.click(screen.getByText('C Dore'));
    fireEvent.click(screen.getByRole('button', { name: '放出' }));
    expect(screen.getByText('デッドキャップ 今季 $3.0M・来季 $3.0M')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '放出' }));
    await waitFor(() => expect(onRelease).toHaveBeenCalledWith(2));
  });
});

describe('practice squad and the fifth-year option (T4-09)', () => {
  it('moves players between the roster and the practice squad; takes the option', async () => {
    const onPractice = vi.fn(async () => {});
    const onOption = vi.fn(async () => {});
    render(<Contracts data={data} onOffer={vi.fn()} onRelease={vi.fn()} onPractice={onPractice} onOption={onOption} />);
    expect(screen.getByText('47/60人・育成1/6')).toBeTruthy(); // one line on a phone (T16-03)
    fireEvent.click(screen.getByText('来季以降も契約'));
    fireEvent.click(screen.getByText('G Hart'));
    fireEvent.click(screen.getByRole('button', { name: 'ロースターへ' }));
    await waitFor(() => expect(onPractice).toHaveBeenCalledWith(4, false));
    fireEvent.click(screen.getByText('E Fay'));
    fireEvent.click(screen.getByRole('button', { name: '育成枠へ' }));
    await waitFor(() => expect(onPractice).toHaveBeenCalledWith(3, true));
    fireEvent.click(screen.getByRole('button', { name: '5年目オプション $7.2M・1年' }));
    await waitFor(() => expect(onOption).toHaveBeenCalledWith(3));
    expect(await screen.findByText('E Fayの5年目オプションを使いました。')).toBeTruthy();
  });
});

describe('the renewals left to Hélène on the screen (T21-07)', () => {
  it('the switch shows the setting and changes it', () => {
    const onChange = vi.fn();
    render(<Contracts data={data} onOffer={vi.fn()} onRelease={vi.fn()} delegate={{ on: false, onChange }} />);
    const her = screen.getByRole('radio', { name: 'エレーヌに任せる' });
    fireEvent.click(her);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
