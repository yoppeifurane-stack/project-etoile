/** T5-08: the use tab shows the week's uses left, blocks what cannot be bought, and sends a use. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { LearningUsesData } from '../ipc/protocol.ts';
import { Uses } from './Uses.tsx';

afterEach(cleanup);

const data: LearningUsesData = {
  weekly: { IT: 5, TD: 2, MP: 2 },
  used: { IT: 0, TD: 2, MP: 0 },
  actions: {
    SPECIAL_TRAINING: { type: 'IT', cost: 30 },
    CHEMISTRY: { type: 'TD', cost: 40 },
    FAN_EVENT: { type: 'MP', cost: 60 },
  },
  players: [{ id: 7, name: 'A Bell', position: 'QB' }],
  menus: ['ACCURACY', 'SPEED'],
  chemistry: [{ kind: 'OL', value: 52.5 }],
  familiarity: { OFF: 50, DEF: 50 },
  prospects: [],
  building: [],
  staff: [],
  popularity: 50,
};

describe('use tab (T5-08)', () => {
  it('weekly uses left, blocked rows, and a special training sent with its target', async () => {
    const spend = vi.fn(async () => 'OK');
    render(<Uses api={{ load: async () => data, spend }} wallet={async () => ({ IT: 100, TD: 100, MP: 10, ETOILE: 0 })} />);
    await screen.findByText('今週あと：IT 5回・TD 0回・MP 2回');
    expect(screen.getByRole('button', { name: '今週の上限' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ポイント不足' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('能力群'), { target: { value: 'SPEED' } });
    fireEvent.click(screen.getByRole('button', { name: '使う（IT 30）' }));
    await waitFor(() => expect(spend).toHaveBeenCalledWith('SPECIAL_TRAINING', { playerId: 7, menu: 'SPEED' }));
    await screen.findByText('「特訓」を使いました。');
  });
});
