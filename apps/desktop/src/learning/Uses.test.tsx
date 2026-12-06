/** T5-08 / T10-07: the points screen — wallets and the week's uses, cards (dimmed with the reason), a sheet that sends a use and stays open. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { LearningUsesData } from '../ipc/protocol.ts';
import { Uses, pointsFor, trainingPreview } from './Uses.tsx';
import { choose } from '../ui/testControls.ts';

afterEach(cleanup);

const skill = (value: number, exp: number, cost = 200) => ({ value, rank: 'D', exp, costs: [cost, cost + 10, cost + 20] });
const data: LearningUsesData = {
  training: {
    exp: 150,
    menus: { ACCURACY: ['SAC', 'MAC'], SPEED: ['SPD', 'ACC'] },
    players: { 7: { SAC: skill(60, 0), MAC: skill(61, 100), SPD: skill(55, 60), ACC: skill(58, 10) } },
  },
  weekly: { IT: 5, TD: 2, MP: 2 },
  used: { IT: 0, TD: 2, MP: 0 },
  actions: {
    SPECIAL_TRAINING: { type: 'IT', cost: 30 },
    CHEMISTRY: { type: 'TD', cost: 40, gain: 5 },
    FAN_EVENT: { type: 'MP', cost: 60, gain: 3 },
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

describe('the preview (T10-07)', () => {
  it('points bought by the experience; uses still needed; the gauge now and after', () => {
    expect(pointsFor(250, [200, 210, 220])).toBe(1);
    expect(pointsFor(410, [200, 210, 220])).toBe(2);
    expect(trainingPreview(skill(60, 0), 150)).toMatchObject({ points: 0, uses: 2, fill: 0, after: 0.75 });
    expect(trainingPreview(skill(60, 100), 150)).toMatchObject({ points: 1, uses: 0, fill: 0.5, after: 1 });
  });
});

describe('the points screen (T5-08, T10-07)', () => {
  it('wallets with the week\'s uses as dots; dimmed cards with the reason; a special training sent; the sheet stays for one more', async () => {
    const up = { playerId: 7, name: 'A Bell', position: 'QB', portrait: { seed: 1, appearance: {} as never }, ovrFrom: 60, ovrTo: 61, ups: [{ key: 'SPD', from: 55, to: 56, fromRank: 'D', toRank: 'C', trained: true }] };
    const spend = vi.fn(async (_a: string, _t: Record<string, unknown>, onGrowth?: (g: typeof up) => void) => {
      onGrowth?.(up);
      return 'OK';
    });
    const cues: string[] = [];
    let loaded = data;
    const load = vi.fn(async () => loaded);
    render(<Uses api={{ load, spend }} wallet={async () => ({ IT: 100, TD: 100, MP: 10, ETOILE: 0 })} cue={(k) => cues.push(k)} />);
    await screen.findByText('今週あと：IT 5回・TD 0回・MP 2回');
    expect(screen.getByLabelText('今週あと5回').textContent).toBe('●●●●●');
    expect(screen.getByLabelText('今週あと0回').textContent).toBe('○○');
    const chem = screen.getByRole('button', { name: /ユニットの連携/ }) as HTMLButtonElement;
    expect(chem.disabled).toBe(true);
    expect(chem.textContent).toContain('今週の上限');
    const fan = screen.getByRole('button', { name: /ファンイベント/ }) as HTMLButtonElement;
    expect(fan.textContent).toContain('ポイント不足');
    fireEvent.click(screen.getByRole('button', { name: /^特訓/ }));
    const sheet = await screen.findByRole('dialog', { name: '特訓' });
    fireEvent.click(within(sheet).getByRole('radio', { name: /スピード/ }));
    // SPD 60/200 + 150 → +1 on the spot; ACC 10/200 → two more
    expect(within(sheet).getByText('使うと +1')).toBeTruthy();
    expect(within(sheet).getByText('あと2回で UP')).toBeTruthy();
    loaded = { ...data, training: { ...data.training, players: { 7: { ...data.training.players[7]!, SPD: skill(55, 210), ACC: skill(58, 160) } } } };
    fireEvent.click(within(sheet).getByRole('button', { name: '使う（IT 30）' }));
    await waitFor(() => expect(spend).toHaveBeenCalledWith('SPECIAL_TRAINING', { playerId: 7, menu: 'SPEED' }, expect.any(Function)));
    await within(sheet).findByText('「特訓」を使いました。');
    expect(cues).toEqual(['points.spend', 'points.up']);
    // the special training rose on the spot (T12-05): UP! with old→new and the new rank
    expect(within(sheet).getByText('UP!')).toBeTruthy();
    expect(within(sheet).getByText('55→56')).toBeTruthy();
    expect(within(sheet).getByLabelText('ランクC')).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: 'もう1回（IT 30）' })).toBeTruthy();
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
    render(<Uses api={{ load: async () => more, spend }} wallet={async () => ({ IT: 500, TD: 0, MP: 0, ETOILE: 0 })} cue={() => {}} />);
    await screen.findByText('伝授中：E Fox ←「ほか」（S Ray、あと 3週、成功率 60%）');
    fireEvent.click(screen.getByRole('button', { name: /コーチ伝授の特訓/ }));
    let sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('S Ray：テスト（レア）')).toBeTruthy();
    // T12-16: the learner from a picker's sheet (no pull-down).
    expect(sheet.querySelector('select')).toBeNull();
    choose('選手', /C Dunn/, sheet);
    sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: '使う（IT 200）' }));
    await waitFor(() => expect(spend).toHaveBeenCalledWith('COACH_TEACHING', { staffId: 3, abilityId: 'QB_X', playerId: 8 }, expect.any(Function)));
    fireEvent.click(within(sheet).getByRole('button', { name: '閉じる' }));
    fireEvent.click(screen.getByRole('button', { name: /克服特訓/ }));
    sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: '使う（IT 40）' }));
    await waitFor(() => expect(spend).toHaveBeenCalledWith('OVERCOME', { playerId: 8, abilityId: 'NEG_Y' }, expect.any(Function)));
  });

  it('scouting: up to three prospects picked by tapping (no list box)', async () => {
    const spend = vi.fn(async () => 'OK');
    const pros = [1, 2, 3, 4].map((id) => ({ id, name: `P ${id}`, position: 'WR', level: 1 }));
    render(<Uses api={{ load: async () => ({ ...data, actions: { SCOUT_FOCUS: { type: 'MP', cost: 40 } }, prospects: pros }), spend }} wallet={async () => ({ IT: 0, TD: 0, MP: 100, ETOILE: 0 })} cue={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: /スカウト集中/ }));
    const sheet = await screen.findByRole('dialog');
    expect(sheet.querySelector('select[multiple]')).toBeNull();
    for (const n of [1, 2, 3]) fireEvent.click(within(sheet).getByRole('button', { name: `WR P ${n}（情報 1）` }));
    expect((within(sheet).getByRole('button', { name: 'WR P 4（情報 1）' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(sheet).getByRole('button', { name: '使う（MP 40）' }));
    await waitFor(() => expect(spend).toHaveBeenCalledWith('SCOUT_FOCUS', { playerIds: [1, 2, 3] }, expect.any(Function)));
  });
});
