/** T4-10: the finance screen (cash, ledger, budget, facilities, the crisis). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { FinanceData } from '../ipc/protocol.ts';
import { Finance } from './Finance.tsx';
import { choose, pickerValue } from '../ui/testControls.ts';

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
  recovery: { level: 1, max: 4, upkeep: 0, venues: ['サウナ'], next: { to: 2, cost: 10, weeks: 2, venue: 'プール・水風呂' } },
}; // prettier-ignore

afterEach(cleanup);

describe('finance screen (T4-10)', () => {
  it('shows the money and facilities, orders after a confirmation, sets the budget', async () => {
    const onUpgrade = vi.fn(async () => {});
    const onBudget = vi.fn(async () => {});
    render(<Finance data={data} onUpgrade={onUpgrade} onBudget={onBudget} />);
    expect(screen.getByText('$32.5M')).toBeTruthy();
    expect(screen.getByText('施設工事')).toBeTruthy();
    expect(screen.getByText('Lv3へ工事中（あと4ターン）')).toBeTruthy();
    expect(screen.getByText('最大レベル')).toBeTruthy();
    expect(screen.getByText('収容 61,000人')).toBeTruthy();
    // A facility's effect as a whole percentage (きまり5).
    expect(screen.getByText('練習経験値 ＋6%')).toBeTruthy();
    expect(screen.getByText('負傷の回復 ＋10%')).toBeTruthy();
    // The ledger and the facilities are row cards (T12-16), no table.
    expect(document.querySelector('table')).toBeNull();
    expect(screen.getByRole('list', { name: '施設' }).querySelectorAll('.ds-rowcard')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Lv3へ $25.0M' }));
    expect(screen.getByText('Lv3へ $25.0M・6ターン → 練習経験値 ＋13%。発注しますか？')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '発注する' }));
    await waitFor(() => expect(onUpgrade).toHaveBeenCalledWith('TRAINING'));
    expect(pickerValue('スカウト予算（年）')).toBe('$4.0M');
    choose('スカウト予算（年）', '$6.5M');
    await waitFor(() => expect(onBudget).toHaveBeenCalledWith(6.5));
  });

  it('the recovery facility (ADR-018): the spots it opens, the next level after a confirmation', async () => {
    const onUpgradeRecovery = vi.fn(async () => {});
    render(<Finance data={data} onUpgrade={vi.fn(async () => {})} onUpgradeRecovery={onUpgradeRecovery} onBudget={vi.fn(async () => {})} />);
    const list = screen.getByRole('list', { name: 'リカバリー施設' });
    expect(list.textContent).toContain('サウナ');
    fireEvent.click(screen.getByRole('button', { name: 'Lv2へ $10.0M' }));
    fireEvent.click(screen.getByRole('button', { name: '発注する' }));
    await waitFor(() => expect(onUpgradeRecovery).toHaveBeenCalled());
  });

  it('in the crisis: the warning, no orders; a refused order says so', async () => {
    render(<Finance data={{ ...data, crisis: true, cash: -12, loan: 50 }} onUpgrade={async () => {}} onBudget={async () => {}} />);
    expect(screen.getByRole('alert').textContent).toContain('経営危機');
    // Every order is off (the budget's picker stays usable, as its pull-down did).
    const orders = screen.getAllByRole('button').filter((b) => !b.hasAttribute('aria-haspopup') && !b.classList.contains('about-btn'));
    expect(orders.length).toBe(3);
    for (const b of orders) expect((b as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    render(<Finance data={data} onUpgrade={async () => { throw new Error('no'); }} onBudget={async () => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /^Lv3へ \$25\.0M/ }));
    fireEvent.click(screen.getByRole('button', { name: '発注する' }));
    expect(await screen.findByText('発注できません。資金と借入の余裕、経営危機を確かめてください。')).toBeTruthy();
  });
});
