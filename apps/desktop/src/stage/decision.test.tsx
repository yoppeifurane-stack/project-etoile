/** T21-06: the decision card (docs/02 §17.6): three choices, each with its preview, then what came of it. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { DecisionCard } from '../ipc/protocol.ts';
import { DecisionSheet, DecisionTag, choiceEffects } from './Decision.tsx';

afterEach(cleanup);
const card: DecisionCard = {
  kind: 'CONTRACT',
  playerId: 12,
  key: 'mio',
  name: 'ミオ',
  position: 'QB',
  ovr: 71,
  age: 24,
  ask: 6.4,
  more: 1,
  choices: [
    { id: 'FULL', salary: 6.4, years: 4, space: 3.6, team: [], affinity: 8, morale: 6, answer: 'ACCEPT' },
    { id: 'LOW', salary: 5.76, years: 4, space: 10, team: [], affinity: 0, morale: 0, answer: 'COUNTER', counter: 6.1 },
    { id: 'LET_GO', space: 10, team: [{ rank: 'OFF', delta: -4 }], affinity: -6, morale: 0 },
  ],
};
const club = { colors: { primary: '#3b2a6b', secondary: '#ffffff' } } as const;

describe('the decision card (T21-06)', () => {
  it('the home’s tag names her and the cards after', () => {
    const open = vi.fn();
    render(<DecisionTag card={card} onOpen={open} />);
    fireEvent.click(screen.getByRole('button'));
    expect(open).toHaveBeenCalled();
    expect(screen.getByRole('button').textContent).toMatch(/ミオの契約/);
    expect(screen.getByRole('button').textContent).toMatch(/ほか1/);
  });

  it('every choice tells the salary, the cap space, the ranks, the heart and the morale (rounded money)', () => {
    expect(choiceEffects(card.choices[0]!).map((e) => e.text)).toEqual(['$6.4M×4年', '空き $3.6M', '＋8', '＋6']);
    expect(choiceEffects(card.choices[1]!).map((e) => e.text)).toEqual(['$5.8M×4年', '空き $10.0M']);
    expect(choiceEffects(card.choices[2]!).map((e) => e.text)).toEqual(['空き $10.0M', '攻撃−4', '−6']);
  });

  it('three choices; a choice blocked by the cap cannot be pressed; after one, her answer', async () => {
    const onDecide = vi.fn(async () => ({ answer: 'COUNTER' as const, counter: 6.1 }));
    const onClose = vi.fn();
    const blocked: DecisionCard = { ...card, choices: [{ ...card.choices[0]!, blocked: 'CAP' }, card.choices[1]!, card.choices[2]!] };
    render(<DecisionSheet card={blocked} club={club} busy={false} onDecide={onDecide} onClose={onClose} />);
    const buttons = screen.getAllByRole('button').filter((b) => b.className.includes('ds-choice'));
    expect(buttons).toHaveLength(3);
    expect((buttons[0] as HTMLButtonElement).disabled).toBe(true);
    expect(buttons[0]!.textContent).toMatch(/キャップの空きが足りない/);
    expect(buttons[1]!.textContent).toMatch(/\$6\.1Mなら/);
    fireEvent.click(buttons[1]!);
    expect(onDecide).toHaveBeenCalledWith(12, 'LOW');
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/\$6\.1Mなら/));
    expect(screen.getByRole('status').textContent).toMatch(/契約の画面/);
    fireEvent.click(screen.getByText('閉じる'));
    expect(onClose).toHaveBeenCalled();
  });

  it('letting her go: said in a few words', async () => {
    render(<DecisionSheet card={card} club={club} busy={false} onDecide={async () => ({})} onClose={() => {}} />);
    fireEvent.click(screen.getByText('契約しない'));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/ミオとは、今季かぎり/));
  });
});
