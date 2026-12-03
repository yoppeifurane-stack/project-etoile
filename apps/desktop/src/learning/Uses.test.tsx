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
  teaching: [],
  programs: [],
  red: [],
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

  it('coach teaching (a coach ability to a player) and overcoming (a red ability), T5-09', async () => {
    const spend = vi.fn(async () => 'OK');
    const more: LearningUsesData = {
      ...data,
      actions: { COACH_TEACHING: { type: 'IT', cost: 200 }, OVERCOME: { type: 'IT', cost: 40 } },
      players: [...data.players, { id: 8, name: 'C Dunn', position: 'QB' }],
      teaching: [{ staffId: 3, staff: 'S Ray', abilityId: 'QB_X', ability: 'テスト', rarity: 'RARE', players: [{ id: 7, chance: 0.5 }, { id: 8, chance: 0.55 }] }],
      programs: [{ player: 'E Fox', ability: 'ほか', staff: 'S Ray', weeksLeft: 3, chance: 0.6 }],
      red: [{ playerId: 8, player: 'C Dunn', abilityId: 'NEG_Y', ability: 'あか' }],
    };
    render(<Uses api={{ load: async () => more, spend }} wallet={async () => ({ IT: 500, TD: 0, MP: 0, ETOILE: 0 })} />);
    await screen.findByText('伝授中：E Fox ←「ほか」（S Ray、あと 3週、成功率 60%）');
    expect(screen.getByText('S Ray：テスト（レア）')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('選手'), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: '使う（IT 200）' }));
    await waitFor(() => expect(spend).toHaveBeenCalledWith('COACH_TEACHING', { staffId: 3, abilityId: 'QB_X', playerId: 8 }));
    fireEvent.click(screen.getByRole('button', { name: '使う（IT 40）' }));
    await waitFor(() => expect(spend).toHaveBeenCalledWith('OVERCOME', { playerId: 8, abilityId: 'NEG_Y' }));
  });
});
