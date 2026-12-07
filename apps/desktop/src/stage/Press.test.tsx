/** T15-09: the press conference sheet (docs/06 §4.21). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { PressView } from '../ipc/protocol.ts';
import { PressCard, PressConference } from './Press.tsx';

afterEach(cleanup);
const q = (id: string, fr: string) => ({
  id,
  textFr: fr,
  textJa: `${id}の質問`,
  answers: [
    { index: 1, textFr: `${id} non`, textJa: 'いいえ', right: false },
    { index: 0, textFr: `${id} oui`, textJa: `${id}の答え`, right: true },
    { index: 2, textFr: `${id} bof`, textJa: 'まあ', right: false },
  ],
});
const press: PressView = { matchId: 7, result: 'WIN', opponent: 'Lyon Lions', score: '27-13', questions: [q('a', 'Bravo ?'), q('b', 'Et elle ?'), q('c', 'Demain ?')], popularity: [0, 1, 1, 2] };

describe('the press conference (T15-09)', () => {
  it('the card on the home names the game', () => {
    const open = vi.fn();
    render(<PressCard press={press} onOpen={open} />);
    fireEvent.click(screen.getByRole('button'));
    expect(open).toHaveBeenCalled();
    expect(screen.getByText(/Lyon Lions/)).toBeTruthy();
  });

  it('three questions: after each pick, right or wrong and the fitting answer; the score at the end', async () => {
    const onAnswer = vi.fn(async () => ({ correct: 2, popularity: 1 }));
    const speak = vi.fn();
    render(<PressConference press={press} speak={speak} onAnswer={onAnswer} onSkip={() => {}} onClose={() => {}} />);
    fireEvent.click(screen.getByLabelText('質問を聞く'));
    expect(speak).toHaveBeenCalledWith('Bravo ?');
    fireEvent.click(screen.getByText('a oui'));
    expect(screen.getByRole('status').textContent).toMatch(/aの答え/);
    fireEvent.click(screen.getByText('次の質問へ'));
    fireEvent.click(screen.getByText('b non'));
    expect(screen.getByRole('status').className).toMatch(/wrong/);
    fireEvent.click(screen.getByText('次の質問へ'));
    fireEvent.click(screen.getByText('c oui'));
    fireEvent.click(screen.getByText('会見を終える'));
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith([0, 1, 0]));
    await waitFor(() => expect(screen.getByText('正解 2 / 3')).toBeTruthy());
  });

  it('skipped before a pick; no voice button without a voice', () => {
    const onSkip = vi.fn();
    render(<PressConference press={press} speak={null} onAnswer={async () => ({ correct: 0, popularity: 0 })} onSkip={onSkip} onClose={() => {}} />);
    expect(screen.queryByLabelText('質問を聞く')).toBeNull();
    fireEvent.click(screen.getByText('今回は出ない'));
    expect(onSkip).toHaveBeenCalled();
  });
});
