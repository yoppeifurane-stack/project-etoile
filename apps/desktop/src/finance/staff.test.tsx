/** T4-11: the staff screen (the club's staff, firing with severance, the market, hiring). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { StaffData, StaffView } from '../ipc/protocol.ts';
import { Staff } from './Staff.tsx';

const r = { offPlaycalling: 70, defPlaycalling: 60, adaptability: 55, gameManagement: 65, discipline: 72, development: 58, scouting: 50 };
const one = (o: Partial<StaffView>): StaffView => ({
  id: 1, name: 'Anne Hale', age: 52, role: 'HC', overall: 63, ratings: r, teachable: [], personality: 'LEADER', salary: 3.2, yearsLeft: 2, former: false, ...o,
}); // prettier-ignore
const data: StaffData = {
  year: 2027,
  staff: [
    one({}),
    one({ id: 2, name: 'Dana Tate', role: 'DC', overall: 60, yearsLeft: 1 }),
    one({ id: 3, name: 'Kate Roy', role: 'SCOUT', overall: 55, ratings: { ...r, scouting: 55, specialty: 'QC' }, salary: 0.5 }),
  ],
  market: [
    one({ id: 9, name: 'Maya Sutton', role: 'OC', overall: 74, ask: 2.6, former: true, teachable: [{ id: 'QB_SURGEON', rarity: 'RARE', name: '外科医' }] }),
    one({ id: 10, name: 'Zoe Ellis', role: 'HC', overall: 70, ask: 5.1 }),
  ],
  roles: { HC: { n: 1, min: 1, max: 1 }, OC: { n: 0, min: 1, max: 1 }, DC: { n: 1, min: 1, max: 1 }, SCOUT: { n: 1, min: 2, max: 4 } },
  severance: 0.5,
  contractYears: 3,
}; // prettier-ignore

afterEach(cleanup);

describe('staff screen (T4-11)', () => {
  it('lists the staff and vacancies, fires after a confirmation, hires from the market', async () => {
    const onHire = vi.fn(async () => {});
    const onFire = vi.fn(async () => {});
    const onExtend = vi.fn(async () => {});
    render(<Staff data={data} onHire={onHire} onFire={onFire} onExtend={onExtend} />);
    // The staff and the market are row cards; pressed, the ratings as chips (T11-09, T12-16, T21-07).
    expect(document.querySelector('table')).toBeNull();
    expect(screen.getByText('評価 63')).toBeTruthy();
    expect(screen.queryByText('攻撃コール 70')).toBeNull();
    fireEvent.click(screen.getByText('K. Roy'));
    expect(screen.getByText('目利き 55')).toBeTruthy();
    expect(screen.getByText('得意 ケベック')).toBeTruthy();
    expect(screen.getAllByText('空席')).toHaveLength(2); // OC and the second scout
    fireEvent.click(screen.getByText('A. Hale'));
    expect(screen.getAllByText('$3.2M').length).toBeGreaterThan(0); // the salary shows when the row opens
    expect(screen.getAllByText('攻撃コール 70').length).toBeGreaterThan(0);
    expect(screen.getAllByText('守備コール 60').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: '解雇' }));
    expect(screen.getByText('解雇すると残りの契約の半分 $3.2M を払います。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '解雇' }));
    await waitFor(() => expect(onFire).toHaveBeenCalledWith(1));
    fireEvent.click(screen.getByText('D. Tate'));
    fireEvent.click(screen.getByRole('button', { name: '2年延長' }));
    await waitFor(() => expect(onExtend).toHaveBeenCalledWith(2));
    // The market by role: HC is full, OC is open; hiring is a secondary button (one primary per screen).
    fireEvent.click(screen.getByText('Z. Ellis'));
    expect((screen.getByRole('button', { name: '雇う' }) as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector('[data-primary]')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'OC 0/1' }));
    fireEvent.click(screen.getByText('M. Sutton'));
    expect(screen.getByText('外科医（レア）')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '雇う' }));
    await waitFor(() => expect(onHire).toHaveBeenCalledWith(9));
  });
});
