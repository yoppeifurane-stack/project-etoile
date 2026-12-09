/** T4-07: the trade screen shows the AI's meter and reasons, sends an offer, answers a proposal. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TradeVerdict } from '@etoile/core';
import type { TradeData } from '../ipc/protocol.ts';
import { Trades } from './Trades.tsx';
import { choose, isOn } from '../ui/testControls.ts';

const pl = (id: number, name: string, o: Partial<TradeData['user']['players'][number]> = {}) => ({
  id, name, position: 'WR', age: 26, ovr: 75, salary: 3, yearsLeft: 2, value: 12, untouchable: false, ...o,
}); // prettier-ignore
const data: TradeData = {
  turnCode: 'W3', open: true, clubs: ['AAA', 'BBB'],
  user: { team: 'USR', mode: 'MIDDLE', needs: [], players: [pl(1, 'A Mine'), pl(2, 'B Mine')], picks: [{ id: 40, year: 2028, round: 2, original: 'USR', value: 12 }] },
  partner: { team: 'AAA', mode: 'REBUILD', needs: ['CB'], players: [pl(11, 'C Star', { untouchable: true }), pl(12, 'D Theirs')], picks: [{ id: 41, year: 2028, round: 1, original: 'CCC', value: 28.8 }] },
  proposals: [{ id: 5, from: 'BBB', give: [{ id: 21, name: 'E Offer', position: 'CB', ovr: 70 }], get: [{ id: 2, name: 'B Mine', position: 'WR', ovr: 75 }] }],
}; // prettier-ignore
const no: TradeVerdict = { accept: false, ratio: 0.8, receive: 12, give: 14, reasons: ['VALUE_LOW', 'NEED_LOW'] };

afterEach(cleanup);

describe('trade screen (T4-07)', () => {
  it('meter with reasons, untouchables locked, an offer sent, a proposal answered', async () => {
    const onEvaluate = vi.fn(async () => no);
    const onPropose = vi.fn(async () => no);
    const onRespond = vi.fn(async () => {});
    render(<Trades data={data} onPartner={async () => {}} onEvaluate={onEvaluate} onPropose={onPropose} onRespond={onRespond} />);
    expect((screen.getByRole('switch', { name: 'C Star' }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText('補強 CB')).toBeTruthy();
    // Values as whole points, $0.1M a year each (きまり5).
    expect(screen.getAllByText('評価 120').length).toBeGreaterThan(0);
    expect(screen.getByText('評価 288')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'A Mine' }));
    expect(isOn('A Mine')).toBe(true);
    // The players are row cards (T12-16), no table.
    expect(document.querySelector('table')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'D Theirs' }));
    await waitFor(() => expect(onEvaluate).toHaveBeenLastCalledWith({ give: [1], get: [12], givePicks: [], getPicks: [] }));
    expect(await screen.findByText(/見合う価値がありません。 受け取る選手のポジションは足りています。/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '提案する' }));
    await waitFor(() => expect(onPropose).toHaveBeenCalledWith({ give: [1], get: [12], givePicks: [], getPicks: [] }));
    expect(await screen.findByText(/AAAは断りました/)).toBeTruthy();
    expect(screen.getByText(/BBBが E Offer（CB 70） を出して/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '受ける' }));
    await waitFor(() => expect(onRespond).toHaveBeenCalledWith(5, true));
    fireEvent.click(screen.getByRole('switch', { name: /2028年 2巡/ }));
    fireEvent.click(screen.getByRole('switch', { name: /2028年 1巡（CCCから）/ }));
    await waitFor(() => expect(onEvaluate).toHaveBeenLastCalledWith({ give: [1], get: [12], givePicks: [40], getPicks: [41] }));
  });

  it('picks the partner club from the sheet (T12-16)', () => {
    const onPartner = vi.fn(async () => {});
    render(<Trades data={data} onPartner={onPartner} onEvaluate={async () => no} onPropose={async () => no} onRespond={async () => {}} />);
    choose('相手チーム', 'BBB');
    expect(onPartner).toHaveBeenCalledWith('BBB');
  });

  it('after the deadline the offer button is off', () => {
    render(<Trades data={{ ...data, open: false }} onPartner={async () => {}} onEvaluate={async () => no} onPropose={async () => no} onRespond={async () => {}} />);
    expect((screen.getByRole('button', { name: '提案する' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('トレード期限を過ぎました')).toBeTruthy();
  });
});
