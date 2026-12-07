/** T5-08 / T10-07 / T12-19: the points screen — one wallet, cards (dimmed with the reason), a sheet with the player cards that sends a use and stays open. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { LearningUsesData } from '../ipc/protocol.ts';
import { Uses, pointsFor, trainingPreview } from './Uses.tsx';

afterEach(cleanup);

const skill = (value: number, exp: number, cost = 200, room = 10) => ({ value, rank: 'D', exp, costs: [cost, cost + 10, cost + 20], room });
const face = { portrait: { seed: 1, appearance: {} as never } };
const player = (id: number, name: string, position: string, jersey: number, ovr = 50) => ({ id, name, position, jersey, ovr, ovrRank: 'E', ...face });
const data: LearningUsesData = {
  club: { colors: { primary: '#223344', secondary: '#ffffff' } },
  training: {
    exp: 150,
    menus: { ACCURACY: ['SAC', 'MAC'], SPEED: ['SPD', 'ACC'] },
    players: { 7: { SAC: skill(60, 0), MAC: skill(61, 100), SPD: skill(55, 60), ACC: skill(58, 10) } },
  },
  actions: {
    SPECIAL_TRAINING: { cost: 30 },
    CHEMISTRY: { cost: 40, gain: 5 },
    FAN_EVENT: { cost: 600, gain: 3 },
  },
  players: [player(7, 'A Bell', 'QB', 12, 61)],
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
  it('one wallet, no weekly limit; dimmed cards with the reason; a special training on her card; the sheet stays for one more', async () => {
    const up = { playerId: 7, name: 'A Bell', position: 'QB', portrait: { seed: 1, appearance: {} as never }, ovrFrom: 60, ovrTo: 61, ups: [{ key: 'SPD', from: 55, to: 56, fromRank: 'D', toRank: 'C', trained: true }] };
    const spend = vi.fn(async (_a: string, _t: Record<string, unknown>, onGrowth?: (g: typeof up) => void) => {
      onGrowth?.(up);
      return 'OK';
    });
    const cues: string[] = [];
    let loaded = data;
    const load = vi.fn(async () => loaded);
    render(<Uses api={{ load, spend }} wallet={async () => ({ PT: 100, ETOILE: 0 })} cue={(k) => cues.push(k)} />);
    await screen.findByLabelText('ポイント 100');
    expect(screen.queryByText(/今週/)).toBeNull();
    const chem = screen.getByRole('button', { name: /ユニットの連携/ }) as HTMLButtonElement;
    expect(chem.disabled).toBe(false);
    expect(chem.textContent).toContain('40ポイント');
    const fan = screen.getByRole('button', { name: /ファンイベント/ }) as HTMLButtonElement;
    expect(fan.textContent).toContain('ポイント不足');
    fireEvent.click(screen.getByRole('button', { name: /^特訓/ }));
    const sheet = await screen.findByRole('dialog', { name: '特訓' });
    fireEvent.click(within(sheet).getByRole('radio', { name: /スピード/ }));
    // her card (T12-19): position, number, name, OVR, the group's values and the room in words
    const card = within(sheet).getByRole('radio', { name: /^QB #12 A Bell、OVR 61/ });
    expect(card.getAttribute('aria-checked')).toBe('true');
    expect(card.getAttribute('aria-label')).toContain('伸びしろ たっぷり');
    expect(card.querySelector('.ds-face svg, .ds-face img')).toBeTruthy();
    // SPD 60/200 + 150 → +1 on the spot; ACC 10/200 → two more
    expect(within(sheet).getByText('使うと +1')).toBeTruthy();
    expect(within(sheet).getByText('あと2回で UP')).toBeTruthy();
    loaded = { ...data, training: { ...data.training, players: { 7: { ...data.training.players[7]!, SPD: skill(55, 210), ACC: skill(58, 160) } } } };
    fireEvent.click(within(sheet).getByRole('button', { name: '使う（30ポイント）' }));
    await waitFor(() => expect(spend).toHaveBeenCalledWith('SPECIAL_TRAINING', { playerId: 7, menu: 'SPEED' }, expect.any(Function)));
    await within(sheet).findByText('「特訓」を使いました。');
    expect(cues).toEqual(['points.spend', 'points.up']);
    // the special training rose on the spot (T12-05): UP! with old→new and the new rank
    expect(within(sheet).getByText('UP!')).toBeTruthy();
    expect(within(sheet).getByText('55→56')).toBeTruthy();
    expect(within(sheet).getByLabelText('ランクC')).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: 'もう1回（30ポイント）' })).toBeTruthy();
  });

  it('coach teaching and overcoming (T5-09): the player on her card (T12-19), a position chip narrows them', async () => {
    const spend = vi.fn(async () => 'OK');
    const more: LearningUsesData = {
      ...data,
      actions: { COACH_TEACHING: { cost: 200 }, OVERCOME: { cost: 40 } },
      players: [...data.players, player(8, 'C Dunn', 'CB', 24), player(9, 'D Eve', 'WR', 81)],
      teaching: [{ staffId: 3, staff: 'S Ray', abilityId: 'QB_X', ability: 'テスト', rarity: 'RARE', players: [{ id: 7, chance: 0.5 }, { id: 8, chance: 0.55 }] }],
      programs: [{ player: 'E Fox', ability: 'ほか', staff: 'S Ray', weeksLeft: 3, chance: 0.6 }],
      red: [
        { playerId: 8, player: 'C Dunn', abilityId: 'NEG_Y', ability: 'あか' },
        { playerId: 9, player: 'D Eve', abilityId: 'NEG_Z', ability: 'くろ' },
        { playerId: 9, player: 'D Eve', abilityId: 'NEG_W', ability: 'しろ' },
      ],
    };
    render(<Uses api={{ load: async () => more, spend }} wallet={async () => ({ PT: 500, ETOILE: 0 })} cue={() => {}} />);
    await screen.findByText('伝授中：E Fox ←「ほか」（S Ray、あと 3週、成功率 60%）');
    fireEvent.click(screen.getByRole('button', { name: /コーチ伝授の特訓/ }));
    let sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('S Ray：テスト（レア）')).toBeTruthy();
    // T12-19: the learner on her card, with her chance; a position chip narrows the cards.
    expect(sheet.querySelector('select')).toBeNull();
    expect(within(sheet).getAllByRole('radio').map((r) => r.getAttribute('aria-label'))).toEqual(['QB #12 A Bell、OVR 61、成功率 50%', 'CB #24 C Dunn、OVR 50、成功率 55%']);
    fireEvent.click(within(sheet).getByRole('button', { name: 'DB' }));
    expect(within(sheet).getAllByRole('radio')).toHaveLength(1);
    fireEvent.click(within(sheet).getByRole('radio', { name: /C Dunn/ }));
    fireEvent.click(within(sheet).getByRole('button', { name: '使う（200ポイント）' }));
    await waitFor(() => expect(spend).toHaveBeenCalledWith('COACH_TEACHING', { staffId: 3, abilityId: 'QB_X', playerId: 8 }, expect.any(Function)));
    fireEvent.click(within(sheet).getByRole('button', { name: '閉じる' }));
    fireEvent.click(screen.getByRole('button', { name: /克服特訓/ }));
    sheet = await screen.findByRole('dialog');
    // only the ones with a red ability, each with them; two reds: pick which
    expect(within(sheet).getAllByRole('radio', { name: /OVR/ }).map((r) => r.getAttribute('aria-label'))).toEqual(['CB #24 C Dunn、OVR 50、赤い能力：あか', 'WR #81 D Eve、OVR 50、赤い能力：くろ・しろ']);
    fireEvent.click(within(sheet).getByRole('radio', { name: /D Eve/ }));
    fireEvent.click(within(sheet).getByRole('radio', { name: 'しろ' }));
    fireEvent.click(within(sheet).getByRole('button', { name: '使う（40ポイント）' }));
    await waitFor(() => expect(spend).toHaveBeenCalledWith('OVERCOME', { playerId: 9, abilityId: 'NEG_W' }, expect.any(Function)));
  });

  it('scouting: up to three prospects picked by tapping (no list box)', async () => {
    const spend = vi.fn(async () => 'OK');
    const pros = [1, 2, 3, 4].map((id) => ({ id, name: `P ${id}`, position: 'WR', level: 1 }));
    render(<Uses api={{ load: async () => ({ ...data, actions: { SCOUT_FOCUS: { cost: 40 } }, prospects: pros }), spend }} wallet={async () => ({ PT: 100, ETOILE: 0 })} cue={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: /スカウト集中/ }));
    const sheet = await screen.findByRole('dialog');
    expect(sheet.querySelector('select[multiple]')).toBeNull();
    for (const n of [1, 2, 3]) fireEvent.click(within(sheet).getByRole('button', { name: `WR P ${n}（情報 1）` }));
    expect((within(sheet).getByRole('button', { name: 'WR P 4（情報 1）' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(sheet).getByRole('button', { name: '使う（40ポイント）' }));
    await waitFor(() => expect(spend).toHaveBeenCalledWith('SCOUT_FOCUS', { playerIds: [1, 2, 3] }, expect.any(Function)));
  });
});

describe('the room to the potential in words (T12-19)', () => {
  it('the mean room of the group: at the cap, a little, some, plenty', async () => {
    const { roomBand } = await import('./PlayerPick.tsx');
    expect(roomBand([skill(60, 0, 200, 0), skill(60, 0, 200, 0)])).toBe('NONE');
    expect(roomBand([skill(60, 0, 200, 2), skill(60, 0, 200, 4)])).toBe('FEW');
    expect(roomBand([skill(60, 0, 200, 6), skill(60, 0, 200, 8)])).toBe('SOME');
    expect(roomBand([skill(60, 0, 200, 12)])).toBe('MANY');
    expect(roomBand([])).toBe('NONE');
  });
});
