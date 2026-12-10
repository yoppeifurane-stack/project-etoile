/** T24-02: the partner's sheet — the mains' face cards first, then the club's French speakers (docs/06 §4.15). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { PartnerData } from '../ipc/protocol.ts';
import { PartnerBox, type PartnerApi } from './Partner.tsx';

afterEach(cleanup);

const face = (playerId: string, name: string) => ({ playerId, name, portrait: { seed: 1, appearance: {} as never } });
const main = (key: string, name: string, french: boolean, onClub: boolean) => ({ key, name, position: 'WR', level: 3, onClub, here: onClub, french, who: face(onClub ? `P${key.length}` : '', name) });
const lines = { GREET: ['Bonjour'], DONE: ['Bravo'], EXAMPLE: [], EVENT: [] };
const talk = { START: [], CORRECT: [], STREAK: [], WRONG: [], END: [], MILESTONE: [] };

function box(data: Partial<PartnerData>, calls: string[]) {
  const api: PartnerApi = {
    data: {
      choices: [main('eva', 'エヴァ', false, true), main('sophie', 'ソフィー', true, true), main('sunny', 'サニー', false, false)],
      speakers: [
        { playerId: 'P40', name: 'Léa Martin', position: 'CB', level: 1 },
        { playerId: 'P41', name: 'Zoé Roy', position: 'S', level: 2 },
      ],
      bonusHere: false,
      givenToday: false,
      affinityOn: true,
      lines,
      talk,
      faces: {},
      ...data,
    },
    club: { colors: { primary: '#000', secondary: '#fff' } } as never,
    choose: async (k) => void calls.push(`main ${k}`),
    choosePlayer: async (id) => void calls.push(`player ${id}`),
    session: async () => undefined,
  };
  return render(<PartnerBox api={api} moment="GREET" />);
}

describe('the partner\'s sheet (T24-02)', () => {
  it('face cards of the mains first (a non-French one too), then the French speakers in a list with its one line', () => {
    const calls: string[] = [];
    box({}, calls);
    fireEvent.click(screen.getByRole('button', { name: '学習パートナーを選ぶ' }));
    const sheet = screen.getByRole('dialog', { name: '学習パートナーを選ぶ' });
    const cards = within(sheet).getAllByRole('button', { name: /を学習パートナーにする$/ });
    expect(cards.map((c) => c.getAttribute('aria-label'))).toEqual(['エヴァを学習パートナーにする', 'ソフィーを学習パートナーにする', 'サニーを学習パートナーにする']);
    expect(within(cards[2]!).getByText('このセーブにいない')).toBeTruthy();
    const heading = within(sheet).getByRole('heading', { name: 'フランス語話者の選手' });
    // The cards come before the list.
    expect(cards[0]!.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(sheet).getByText('自チームの選手だけ選べます（このセーブだけ。チームを離れると外れます）。')).toBeTruthy();
    fireEvent.click(cards[0]!);
    expect(calls).toEqual(['main eva']);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '学習パートナーを選ぶ' }));
    fireEvent.click(screen.getByRole('button', { name: /Zoé Roy/ }));
    expect(calls).toEqual(['main eva', 'player P41']);
    fireEvent.click(screen.getByRole('button', { name: '学習パートナーを選ぶ' }));
    fireEvent.click(screen.getByRole('button', { name: 'パートナーなしにする' }));
    expect(calls).toEqual(['main eva', 'player P41', 'main null']);
  });

  it('the one chosen is marked; with a partner the button reads 「相手を変える」; no speaker: one line', () => {
    box({ key: 'sophie', partner: face('P6', 'ソフィー'), speakers: [] }, []);
    fireEvent.click(screen.getByRole('button', { name: '相手を変える' }));
    expect(screen.getByRole('button', { name: 'ソフィーを学習パートナーにする' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'エヴァを学習パートナーにする' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText('いまチームにフランス語話者の選手はいません。')).toBeTruthy();
  });

  it('a French speaker named for this save is marked in the list', () => {
    box({ player: 'P40', partner: face('P40', 'Léa') }, []);
    fireEvent.click(screen.getByRole('button', { name: '相手を変える' }));
    expect(screen.getByRole('button', { name: /Léa Martin/ }).getAttribute('aria-pressed')).toBe('true');
  });
});
