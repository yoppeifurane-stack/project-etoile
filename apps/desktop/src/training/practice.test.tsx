/** T4-04: the practice screen sends the plan and the changed menus. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { PracticeData } from '../ipc/protocol.ts';
import { Practice, riskOf } from './Practice.tsx';

const data: PracticeData = {
  plan: { intensity: 'NORMAL', focus: 'BALANCED', drills: [], auto: true },
  maxDrills: 2,
  players: [
    { id: 1, name: 'A Bell', position: 'QB', ovr: 70, fatigue: 10, condition: 'GOOD', menu: 'ACCURACY', auto: true, expected: 18, injury: 1, reds: [] },
    { id: 2, name: 'C Dore', position: 'WR', ovr: 65, fatigue: 65, condition: 'POOR', menu: 'ROUTE', auto: true, expected: 17, injury: 1.3, reds: [{ id: 'RED_FUMBLER', nameJa: 'ファンブル癖' }] },
  ],
};

describe('practice screen (T4-04)', () => {
  it('shows the coach’s menus and risk, and saves the edits', async () => {
    const onSave = vi.fn(async () => data);
    render(<Practice data={data} onSave={onSave} />);
    expect(screen.getByText('コーチ（精度）')).toBeTruthy();
    expect(screen.getByText('中')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('強度'), { target: { value: 'HARD' } });
    fireEvent.click(screen.getByLabelText(/パスゲーム/));
    fireEvent.change(screen.getByLabelText('C Doreの個別メニュー'), { target: { value: 'OVERCOME' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith(
      { intensity: 'HARD', focus: 'BALANCED', drills: ['PASS_GAME'], auto: false },
      [{ id: 2, menu: 'OVERCOME', target: 'RED_FUMBLER' }],
    );
    expect(await screen.findByText('保存しました')).toBeTruthy();
  });

  it('risk bands', () => {
    expect(riskOf(1)).toBe('LOW');
    expect(riskOf(1.15)).toBe('MID');
    expect(riskOf(1.5)).toBe('HIGH');
  });
});
