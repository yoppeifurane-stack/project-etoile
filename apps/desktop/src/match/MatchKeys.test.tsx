/** 「今日の鍵」 (T20-01, docs/02 §17.4): three cards with their previews, a card or none chosen. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MatchKeys } from './MatchKeys.tsx';
import type { MatchKeysData } from '../ipc/protocol.ts';

afterEach(cleanup);

const data: MatchKeysData = {
  opponent: { abbr: 'STL', name: 'St. Louis Arches', colors: { primary: '#123', secondary: '#fff' } },
  tendency: { runPct: 46, blitzPct: 31, coverage: 'カバー3' },
  strength: 'PASS',
  cards: [
    { id: 'COACH', lean: 'PASS', runPct: 44, blitzPct: 22, deepShots: 'LOW' },
    { id: 'RUN_PUSH', lean: 'RUN', runPct: 60, blitzPct: 22, deepShots: 'LOW' },
    { id: 'DEFENSE_STOP', lean: 'DEFENSE', runPct: 48, blitzPct: 35, deepShots: 'STANDARD' },
  ],
};

describe('「今日の鍵」 (T20-01)', () => {
  it('the opponent’s tendency, our strength, three named cards with whole numbers', () => {
    render(<MatchKeys data={data} busy={false} onChoose={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText(/St\. Louis Arches：ラン 46%・ブリッツ 31%/)).toBeTruthy();
    expect(screen.getByText('こちらの強み：パス')).toBeTruthy();
    expect(screen.getByRole('listitem', { name: /コーチの推奨.*ラン 44%・ブリッツ 22%・深いパス 少なめ/ })).toBeTruthy();
    expect(screen.getByRole('listitem', { name: /ランで押す/ })).toBeTruthy();
    expect(screen.getByRole('listitem', { name: /守備で止める.*ブリッツ 35%/ })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\d\.\d/);
  });
  it('a card chooses its key; 「このまま観戦」 none; each card answers the tap', () => {
    const onChoose = vi.fn();
    render(<MatchKeys data={data} busy={false} onChoose={onChoose} onClose={vi.fn()} />);
    const card = screen.getByRole('listitem', { name: /ランで押す/ });
    expect(card.getAttribute('data-feel')).toBe('decide');
    fireEvent.click(card);
    expect(onChoose).toHaveBeenCalledWith('RUN_PUSH');
    fireEvent.click(screen.getByRole('button', { name: 'このまま観戦' }));
    expect(onChoose).toHaveBeenLastCalledWith(null);
  });
  it('the opponent’s ace by face (T22-03)', () => {
    const rival = { id: 'luana', playerId: 'P40', name: 'ルアナ', position: 'S', club: data.opponent, portrait: { seed: 9, appearance: {} as never } };
    render(<MatchKeys data={{ ...data, rival }} busy={false} onChoose={vi.fn()} onClose={vi.fn()} />);
    expect(document.querySelector('.match-keys-rival')!.textContent).toBe('相手のエースルアナSTL・S');
  });
  it('the card chosen before is marked', () => {
    render(<MatchKeys data={{ ...data, chosen: 'DEFENSE_STOP' }} busy={false} onChoose={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('listitem', { name: /守備で止める/ }).className).toMatch(/chosen/);
  });
});
