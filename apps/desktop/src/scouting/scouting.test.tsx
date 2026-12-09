/** T4-08: scouts' targets, prospects by level with the board, the draft day. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { DraftData, ProspectView, ScoutingData } from '../ipc/protocol.ts';
import { ScoutingDraft } from './ScoutingDraft.tsx';
import { choose, pickerValue } from '../ui/testControls.ts';

afterEach(cleanup);

const pv = (id: number, name: string, o: Partial<ProspectView> = {}): ProspectView => ({
  id, name, position: 'CB', region: 'QC', age: 22, heightCm: 170, weightKg: 62, level: 0, toNext: 10, udfa: false, ...o,
}); // prettier-ignore
const scouting: ScoutingData = {
  turnCode: 'W3', year: 2028, perScout: 20, groups: ['CB', 'QB'], regions: ['US', 'QC'],
  scouts: [{ slot: 1, target: { type: 'AUTO', value: 'CB' } }, { slot: 2, target: { type: 'REGION', value: 'QC' } }],
  prospects: [
    pv(1, 'Maëlle Dubois', { level: 3, toNext: 0, ovr: [66, 70], potential: ['A', 'B'], personality: 'LEADER', growth: 'LATE', board: 1,
      abilities: [{ rarity: 'RARE', category: 'POSITIVE', id: 'X', name: '鉄壁' }] }),
    pv(2, 'Emma Garcia', { position: 'QB', region: 'US', level: 2, toNext: 40, ovr: [60, 68], personality: 'COOL', growth: 'EARLY', abilities: [{ rarity: 'ELITE', category: 'POSITIVE' }, {}] }),
    pv(3, 'Zara Okon', { position: 'QB', region: 'US' }),
  ],
}; // prettier-ignore
const handlers = () => ({
  onTab: vi.fn(),
  onSaveScouts: vi.fn(async () => {}),
  onSaveBoard: vi.fn(async () => {}),
  onDraftAdvance: vi.fn(async () => 3),
  onDraftPick: vi.fn(async () => {}),
});

describe('scouting and draft screen (T4-08)', () => {
  it('saves a scout set to one prospect', async () => {
    const h = handlers();
    render(<ScoutingDraft tab="scouts" scouting={scouting} draft={null} {...h} />);
    // The explanation behind 「？」 (きまり5).
    expect(screen.queryByText(/毎週 20 ポイント/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'スカウト配置の説明' }));
    expect(screen.getByText(/毎週 20 ポイント/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }));
    // The target is a switch, the one to watch a picker (T12-16).
    const type = screen.getByRole('radiogroup', { name: 'スカウト1の担当' });
    fireEvent.click(within(type).getByRole('radio', { name: '個人' }));
    expect(within(type).getByRole('radio', { name: '個人' }).getAttribute('aria-checked')).toBe('true');
    expect(pickerValue('スカウト1の担当先')).toBe('Maëlle Dubois');
    choose('スカウト1の担当先', 'Emma Garcia');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() =>
      expect(h.onSaveScouts).toHaveBeenCalledWith([
        { slot: 1, target: { type: 'PLAYER', value: '2' } },
        { slot: 2, target: { type: 'REGION', value: 'QC' } },
      ]),
    );
  });

  it('shows what each level reveals and puts a prospect on the board', async () => {
    const h = handlers();
    render(<ScoutingDraft tab="prospects" scouting={scouting} draft={null} {...h} />);
    // A row: the name, the level, the position and the OVR range; pressed, the rest.
    expect(screen.getByText('66〜70')).toBeTruthy();
    expect(screen.queryByText('A〜B')).toBeNull();
    fireEvent.click(screen.getByText('M. Dubois'));
    expect(screen.getByText('A〜B')).toBeTruthy();
    expect(screen.getByText(/鉄壁/)).toBeTruthy();
    expect(screen.getByText('リーダー・晩成？')).toBeTruthy();
    fireEvent.click(screen.getByText('Z. Okon'));
    expect(screen.getByText('L0（あと10）')).toBeTruthy();
    // Row cards (T12-16), no table; the filter is a picker.
    expect(document.querySelector('table')).toBeNull();
    expect(screen.getByRole('list', { name: '新人候補' }).querySelectorAll('.ds-rowcard')).toHaveLength(3);
    choose('ポジション群', 'QB');
    expect(screen.getByRole('list', { name: '新人候補' }).querySelectorAll('.ds-rowcard')).toHaveLength(2);
    choose('ポジション群', 'すべて');
    // Zara Okon's row is still open: its board button.
    fireEvent.click(screen.getByRole('button', { name: 'Zara Okonをボードに入れる' }));
    await waitFor(() => expect(h.onSaveBoard).toHaveBeenCalledWith([1, 3]));
  });

  it('draft day: advance to the user, then pick', async () => {
    const h = handlers();
    const base: DraftData = {
      year: 2028, live: true, user: 'NYV', userTeamId: 3, mine: [{ overall: 3, round: 1 }], available: scouting.prospects, done: false,
      userOnClock: false, clock: { overall: 1, round: 1, team: 'LAS' },
      picks: [{ overall: 1, round: 1, team: 'LAS', original: 'LAS' }, { overall: 2, round: 1, team: 'SEA', original: 'CHI' }, { overall: 3, round: 1, team: 'NYV', original: 'NYV' }],
    }; // prettier-ignore
    const { rerender } = render(<ScoutingDraft tab="draft" scouting={scouting} draft={base} {...h} />);
    expect(screen.getByText('LASが指名中（1巡・全体1位）')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '自分の番まで進める' }));
    await waitFor(() => expect(h.onDraftAdvance).toHaveBeenCalled());
    const after: DraftData = {
      ...base, userOnClock: true, clock: { overall: 3, round: 1, team: 'NYV' }, available: [scouting.prospects[0]!],
      picks: [
        { ...base.picks[0]!, player: { id: 2, name: 'Emma Garcia', position: 'QB' } },
        { ...base.picks[1]!, player: { id: 3, name: 'Zara Okon', position: 'QB' } },
        base.picks[2]!,
      ],
    }; // prettier-ignore
    rerender(<ScoutingDraft tab="draft" scouting={scouting} draft={after} {...h} />);
    expect(await screen.findByText(/2位（1巡） SEA（CHIから）：Zara Okon（QB）/)).toBeTruthy();
    expect(screen.getByText(/あなたの指名です/)).toBeTruthy();
    fireEvent.click(screen.getByText('M. Dubois', { selector: '.mg-row-name' }));
    fireEvent.click(screen.getByRole('button', { name: 'Maëlle Duboisを指名する' }));
    await waitFor(() => expect(h.onDraftPick).toHaveBeenCalledWith(1));
  });
});
