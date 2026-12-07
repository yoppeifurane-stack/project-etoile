/** T15-04: messages during a session and the home's promises (docs/02 §10.12 の3, docs/06 §4.15). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessageCard, MESSAGE_NUMBERS, PromiseCards, messageDue, shareOf, voiced } from './Messages.tsx';
import type { MessageAnswer, MessageView, PromiseView } from '../ipc/protocol.ts';

afterEach(cleanup);

const who = { playerId: 'P7', name: 'ソフィー', portrait: { seed: 1, appearance: {} } } as unknown as MessageView['from'];
const view: MessageView = {
  id: 3,
  from: who,
  text: 'On va au café ensemble ?',
  replies: [
    { index: 2, text: "C'est mon livre." },
    { index: 0, text: 'Avec plaisir !' },
    { index: 1, text: "Je n'ai pas de voiture." },
  ],
  invite: true,
};
const promise: PromiseView = { id: 9, with: who, kind: 'OUTING', target: 'cafe', targetName: 'カフェ', daysLeft: 14 };

describe('when a message comes (T15-04)', () => {
  it('every 20 answers by the chance, at most two a session, the same for the same session', () => {
    expect(MESSAGE_NUMBERS).toMatchObject({ every: 20, chance: 0.4, perSession: 2 });
    expect(messageDue('k', 19, 0)).toBe(false);
    expect(messageDue('k', 0, 0)).toBe(false);
    const sure = { ...MESSAGE_NUMBERS, chance: 1 };
    expect(messageDue('k', 20, 0, sure)).toBe(true);
    expect(messageDue('k', 40, 1, sure)).toBe(true);
    expect(messageDue('k', 60, 2, sure)).toBe(false);
    expect(messageDue('k', 20, 0, { ...sure, chance: 0 })).toBe(false);
    // About 40% of the sessions get one at 20 answers.
    let n = 0;
    for (let i = 0; i < 2000; i++) if (messageDue(`s${i}`, 20, 0)) n++;
    expect(n / 2000).toBeGreaterThan(0.35);
    expect(n / 2000).toBeLessThan(0.45);
    expect(messageDue('k', 20, 0)).toBe(messageDue('k', 20, 0));
    // About 30% read aloud.
    let v = 0;
    for (let i = 0; i < 2000; i++) if (voiced(i)) v++;
    expect(v / 2000).toBeGreaterThan(0.25);
    expect(v / 2000).toBeLessThan(0.35);
    expect(shareOf('a')).toBeGreaterThanOrEqual(0);
    expect(shareOf('a')).toBeLessThan(1);
  });
});

describe('the message card (T15-04)', () => {
  it('the French and three replies; after one, the translation, her answer, the affinity and the promise', async () => {
    const answer = vi.fn(async (): Promise<MessageAnswer> => ({
      right: true,
      translation: 'いっしょにカフェに行かない？',
      replyJa: 'よろこんで！',
      rightText: 'Avec plaisir !',
      reaction: 'やった。約束だよ！',
      lines: [{ kind: 'AFFINITY', name: 'ソフィー', points: 4, level: 2, levelUp: false }],
      promise,
    }));
    const done = vi.fn();
    render(<MessageCard message={view} speak={null} onAnswer={answer} onDone={done} />);
    expect(screen.getByText('On va au café ensemble ?')).toBeTruthy();
    expect(screen.getByText('お誘い')).toBeTruthy();
    expect(screen.queryByText(/訳：/)).toBeNull();
    fireEvent.click(screen.getByText('Avec plaisir !'));
    await waitFor(() => expect(screen.getByText(/訳：いっしょにカフェ/)).toBeTruthy());
    expect(answer).toHaveBeenCalledWith(0);
    expect(screen.getByText(/やった。約束だよ/)).toBeTruthy();
    expect(screen.getByText(/親密度 \+4/)).toBeTruthy();
    expect(screen.getByText(/約束：カフェ（あと14日）/)).toBeTruthy();
    expect(screen.queryByText(/意味の合う返事/)).toBeNull();
    fireEvent.click(screen.getByText('学習にもどる'));
    expect(done).toHaveBeenCalled();
  });
  it('a reply that does not fit shows the one that did; a voice message is read aloud first', async () => {
    const speak = vi.fn(async () => undefined);
    const answer = async (): Promise<MessageAnswer> => ({ right: false, translation: 't', replyJa: 'r', rightText: 'Avec plaisir !', reaction: 'ふふ。', lines: [{ kind: 'AFFINITY', name: 'ソフィー', points: 2, level: 1, levelUp: false }] });
    render(<MessageCard message={view} speak={speak} onAnswer={answer} onDone={() => {}} />);
    expect(speak).toHaveBeenCalledWith(view.text);
    expect(screen.queryByText(view.text)).toBeNull();
    fireEvent.click(screen.getByText('文字で見る'));
    expect(screen.getByText(view.text)).toBeTruthy();
    fireEvent.click(screen.getByText("C'est mon livre."));
    await waitFor(() => expect(screen.getByText(/意味の合う返事：Avec plaisir/)).toBeTruthy());
    expect(screen.getByText(/親密度 \+2/)).toBeTruthy();
  });
});

describe('the home promises (T15-04)', () => {
  it('who, where and the days left; 「行く」 in an action slot only', () => {
    const go = vi.fn();
    const { rerender } = render(<PromiseCards promises={[promise, { ...promise, id: 10, daysLeft: 0 }]} canGo={true} onGo={go} />);
    expect(screen.getAllByText(/ソフィーとカフェへ行く約束/).length).toBe(2);
    expect(screen.getByText(/あと14日/)).toBeTruthy();
    expect(screen.getByText(/今日まで/)).toBeTruthy();
    fireEvent.click(screen.getAllByText('行く')[0]!);
    expect(go).toHaveBeenCalledWith(promise);
    rerender(<PromiseCards promises={[promise]} canGo={false} onGo={go} />);
    expect((screen.getByText('行く').closest('button') as HTMLButtonElement).disabled).toBe(true);
    // Hurt: the outing waits.
    rerender(<PromiseCards promises={[{ ...promise, hurt: true }]} canGo={true} onGo={go} />);
    expect(screen.getByText(/けがが治るまで待つ/)).toBeTruthy();
    expect((screen.getByText('行く').closest('button') as HTMLButtonElement).disabled).toBe(true);
  });
});
