/** T4-04, T12-04: the practice screen's focus unit, intensity, and the players' menus. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FOCUS_UNITS } from '@etoile/content';
import type { PracticeData, PracticeUnitView } from '../ipc/protocol.ts';
import { Practice, riskOf } from './Practice.tsx';

const at = (unit: number, others: number, fatigue: number, injury: number) => ({ unit, others, fatigue, injury });
const unit = (u: PracticeUnitView['unit'], level = 1): PracticeUnitView => ({
  unit: u,
  attrs: u === 'REST' ? [] : ['SAC', 'MAC', 'DAC'],
  positions: u === 'REST' ? [] : ['QB'],
  level,
  points: 4,
  next: 7,
  growth: 1,
  byIntensity:
    u === 'REST'
      ? { LIGHT: at(0, 0, -23, 1), NORMAL: at(0, 0, -15, 1), HARD: at(0, 0, -15, 1) }
      : { LIGHT: at(14.7, 9.1, -8, 1), NORMAL: at(21, 13, 0, 1), HARD: at(27.3, 16.9, 6, 1.15) },
  faces:
    u === 'PASS_GAME'
      ? [{ playerId: 1, name: 'ベル', portrait: { seed: 1, appearance: { hairColor: 'BLACK', hairStyle: 'STRAIGHT', hairLength: 'LONG', eyeColor: 'BROWN', skinTone: 2, build: 'ATHLETIC', features: [] } as never } }]
      : [],
});

const data: PracticeData = {
  plan: { intensity: 'NORMAL', unit: 'COVERAGE', auto: true },
  club: { colors: { primary: '#123456', secondary: '#abcdef' } },
  teamFatigue: 20,
  units: FOCUS_UNITS.map((u) => unit(u, u === 'PASS_GAME' ? 3 : 1)),
  players: [
    { id: 1, name: 'A Bell', position: 'QB', ovr: 70, fatigue: 10, condition: 'GOOD', menu: 'ACCURACY', auto: true, expected: 18, injury: 1, reds: [] },
    { id: 2, name: 'C Dore', position: 'WR', ovr: 65, fatigue: 65, condition: 'POOR', menu: 'ROUTE', auto: true, expected: 17, injury: 1.3, reds: [{ id: 'RED_FUMBLER', nameJa: 'ファンブル癖' }] },
  ],
};

describe('practice screen (T4-04, T12-04)', () => {
  afterEach(cleanup);
  it('six big unit buttons: the coach’s pick, level, faces, what rises and how much', () => {
    render(<Practice data={data} onSave={vi.fn(async () => data)} />);
    const group = screen.getByRole('radiogroup', { name: '今週の重点ユニット' });
    const buttons = within(group).getAllByRole('radio');
    expect(buttons.map((b) => b.querySelector('.unit-name')!.textContent)).toEqual([
      'パスゲーム', 'ランゲーム', 'パスラッシュ', 'カバレッジ', 'キッキング', '休養',
    ]); // prettier-ignore
    expect(buttons[3]!.getAttribute('aria-checked')).toBe('true');
    expect(buttons[0]!.textContent).toContain('Lv3');
    expect(buttons[0]!.textContent).toContain('短距離精度');
    // Integers only, the others' in the label (T19-05, docs/06 §3.3 きまり2・3).
    expect(buttons[0]!.textContent).toContain('経験値 +21');
    expect(buttons[0]!.textContent).not.toMatch(/ほか|\d\.\d/);
    expect(buttons[0]!.getAttribute('aria-label')).toContain('ほかの選手 +13');
    expect(buttons[0]!.querySelectorAll('.unit-faces img').length).toBe(1);
    expect(buttons[5]!.textContent).not.toContain('経験値 +');
    expect(buttons[5]!.textContent).toContain('−15');
  });

  it('a tap on a unit or an intensity keeps the plan at once; the menus save under 細かい設定', async () => {
    const onSave = vi.fn(async (plan: PracticeData['plan']) => ({ ...data, plan }));
    render(<Practice data={data} onSave={onSave} />);
    fireEvent.click(screen.getByRole('radio', { name: /^パスゲーム/ }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ intensity: 'NORMAL', unit: 'PASS_GAME', auto: false }, []));
    fireEvent.click(screen.getByRole('radio', { name: 'ハード' }));
    await waitFor(() => expect(onSave).toHaveBeenLastCalledWith({ intensity: 'HARD', unit: 'PASS_GAME', auto: false }, []));
    // The buttons follow the intensity.
    expect(screen.getByRole('radio', { name: /^パスゲーム/ }).textContent).toContain('経験値 +27.3');
    // T12-13: the menus as row cards with a picker (a sheet from below), not a table.
    fireEvent.click(screen.getByRole('button', { name: /細かい設定/ }));
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('コーチ（精度）')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /C Doreの個別メニュー/ }));
    fireEvent.click(within(screen.getAllByRole('dialog').at(-1)!).getByRole('radio', { name: /ファンブル|克服/ }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenLastCalledWith({ intensity: 'HARD', unit: 'PASS_GAME', auto: false }, [
        { id: 2, menu: 'OVERCOME', target: 'RED_FUMBLER' },
      ]),
    );
    expect(await screen.findByText('保存しました')).toBeTruthy();
  });

  it('the chosen card has the gold 重点; 「○○で決定」 goes back; 「コーチに任せる」 is a pressed button', async () => {
    const onDone = vi.fn();
    const onSave = vi.fn(async (plan: PracticeData['plan']) => ({ ...data, plan }));
    render(<Practice data={data} onSave={onSave} onDone={onDone} />);
    const chosen = screen.getByRole('radio', { name: /^カバレッジ/ });
    expect(chosen.querySelector('.ds-goldmark')!.textContent).toBe('重点');
    expect(screen.getAllByText('重点')).toHaveLength(1);
    const auto = screen.getByRole('button', { name: 'コーチに任せる' });
    expect(auto.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(auto);
    await waitFor(() => expect(onSave).toHaveBeenLastCalledWith({ intensity: 'NORMAL', unit: 'COVERAGE', auto: false }, []));
    fireEvent.click(screen.getByRole('button', { name: 'カバレッジで決定' }));
    expect(onDone).toHaveBeenCalled();
    expect(screen.getByRole('radiogroup', { name: '強度' })).toBeTruthy();
  });

  it('risk bands', () => {
    expect(riskOf(1)).toBe('LOW');
    expect(riskOf(1.15)).toBe('MID');
    expect(riskOf(1.5)).toBe('HIGH');
  });

  it('the learning tailwind (T19-05): the week’s percent, else the stock’s now; the stock of answers', () => {
    render(<Practice data={{ ...data, tailwind: { charged: true, pct: 10, answers: 50, ups: 3 } }} stock={{ stock: 80, pct: 10 }} onSave={vi.fn(async () => data)} />);
    expect(document.querySelector('.practice-tailwind')!.textContent).toContain('学習の追い風 +10%');
    expect(document.querySelector('.practice-tailwind')!.textContent).toContain('たくわえ 80問');
    cleanup();
    render(<Practice data={{ ...data, tailwind: { charged: false, pct: 0, answers: 0, ups: 0 } }} stock={{ stock: 20, pct: 4 }} onSave={vi.fn(async () => data)} />);
    expect(document.querySelector('.practice-tailwind')!.textContent).toContain('+4%');
    cleanup();
    render(<Practice data={data} onSave={vi.fn(async () => data)} />);
    expect(document.querySelector('.practice-tailwind')).toBeNull();
  });
});
