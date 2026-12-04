/** T4-10: the finance screen (cash, ledger, budget, facilities, the crisis). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { FinanceData } from '../ipc/protocol.ts';
import { Finance } from './Finance.tsx';

const data: FinanceData = {
  year: 2027, cash: 32.5, loan: 0, loanMax: 50, loanRate: 0.05, crisis: false, popularity: 65, market: 5,
  budget: { value: 4, min: 2, max: 8, scale: 1 }, cap: { cap: 160, floor: 136, payroll: 144 },
  season: { rows: [{ category: 'MEDIA', amount: 6.11 }, { category: 'CONSTRUCTION', amount: -18 }], net: -11.89 },
  turns: [{ turn: 6, net: -18.5 }, { turn: 7, net: 1.2 }], upkeep: 8,
  facilities: [
    { kind: 'TRAINING', level: 2, effect: 1.0625, upkeep: 1.5, next: { to: 3, cost: 25, weeks: 6, effect: 1.125 } },
    { kind: 'MEDICAL', level: 2, effect: 1.1, upkeep: 1.5, upgrading: { to: 3, turnsLeft: 4 } },
    { kind: 'ANALYTICS', level: 5, effect: 1.4, upkeep: 3 },
    { kind: 'STADIUM', level: 3, effect: 61000, upkeep: 2, next: { to: 4, cost: 90, weeks: 33, effect: 66500 } },
    { kind: 'ACADEMY', level: 2, effect: 5, upkeep: 1.5, next: { to: 3, cost: 20, weeks: 7, effect: 10 } },
  ],
}; // prettier-ignore

afterEach(cleanup);

describe('finance screen (T4-10)', () => {
  it('shows the money and facilities, orders after a confirmation, sets the budget', async () => {
    const onUpgrade = vi.fn(async () => {});
    const onBudget = vi.fn(async () => {});
    render(<Finance data={data} onUpgrade={onUpgrade} onBudget={onBudget} />);
    expect(screen.getByText('$32.50M')).toBeTruthy();
    expect(screen.getByText('施設工事')).toBeTruthy();
    expect(screen.getByText('Lv3へ工事中（あと4ターン）')).toBeTruthy();
    expect(screen.getByText('最大レベル')).toBeTruthy();
    expect(screen.getByText('収容 61,000人')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lv3へ（$25.0M・6ターン → 練習経験値 ×1.13）' }));
    expect(screen.getByText('Lv3へ $25.0M・6ターンで発注しますか？')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '発注する' }));
    await waitFor(() => expect(onUpgrade).toHaveBeenCalledWith('TRAINING'));
    fireEvent.change(screen.getByLabelText('スカウト予算（年）'), { target: { value: '6.5' } });
    await waitFor(() => expect(onBudget).toHaveBeenCalledWith(6.5));
  });

  it('in the crisis: the warning, no orders; a refused order says so', async () => {
    render(<Finance data={{ ...data, crisis: true, cash: -12, loan: 50 }} onUpgrade={async () => {}} onBudget={async () => {}} />);
    expect(screen.getByRole('alert').textContent).toContain('経営危機');
    for (const b of screen.getAllByRole('button')) expect((b as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    render(<Finance data={data} onUpgrade={async () => { throw new Error('no'); }} onBudget={async () => {}} />);
    fireEvent.click(screen.getAllByRole('button')[0]!);
    fireEvent.click(screen.getByRole('button', { name: '発注する' }));
    expect(await screen.findByText('発注できません（資金と借入の余裕、経営危機を確かめてください）。')).toBeTruthy();
  });
});
