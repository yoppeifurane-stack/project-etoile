/** The intimate spots' invitations on the home (ADR-018, docs/06 §4.19). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { VenueView } from '../ipc/protocol.ts';
import { VenuePicker } from './Stage.tsx';
import { OutingScreen } from './OutingScreen.tsx';

afterEach(cleanup);

const face = (playerId: string, name: string, invites: boolean) => ({ playerId, name, portrait: { seed: 1, appearance: null }, invites }) as unknown as VenueView['present'][number];
const venues: VenueView[] = [
  { id: 'sauna', name: 'サウナ', tier: 2, location: 'sauna', facilityLevel: 1, present: [face('P1', 'サニー', true), face('P2', 'エヴァ', false)] },
  { id: 'pool', name: 'プール・水風呂', tier: 2, location: 'pool', facilityLevel: 2, locked: 'FACILITY', present: [] },
];

describe('the invitations to the intimate spots (ADR-018)', () => {
  it('she invites; the GM goes, or says no and the invitation goes away', () => {
    const onGo = vi.fn();
    render(<VenuePicker venues={venues} busy={false} onGo={onGo} onBack={() => {}} />);
    expect(screen.getByText('サニーがサウナに誘っています')).toBeTruthy();
    expect(screen.queryByText(/エヴァが/)).toBeNull();
    expect(screen.getByText('プール・水風呂：リカバリー施設 Lv2 で使えます')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'サニーとサウナへ行く' }));
    expect(onGo).toHaveBeenCalledWith('sauna', 'P1');
    fireEvent.click(screen.getByRole('button', { name: 'サニーの誘いを断る' }));
    expect(screen.queryByText('サニーがサウナに誘っています')).toBeNull();
    expect(screen.getByText('今日は誰も誘っていないようだ。')).toBeTruthy();
  });

  it('below the fan-service setting: one line says why', () => {
    render(<VenuePicker venues={venues.map((v) => ({ ...v, locked: 'FAN_SERVICE' as const, present: [] }))} busy={false} onGo={() => {}} onBack={() => {}} />);
    expect(screen.getByText('設定のファンサービスを2以上にすると使えます。')).toBeTruthy();
  });

  it('the outside spots (night pool, spa) on the outing screen of cards (T12-17): who invites, above the team', () => {
    const onVenue = vi.fn();
    const outside: VenueView[] = [{ id: 'nightpool', name: 'ナイトプール', tier: 2, location: 'night_pool', present: [face('P1', 'サニー', true)] }];
    render(
      <OutingScreen
        outing={{ partners: [], spots: [] }}
        club={{ colors: { primary: '#123456', secondary: '#ffffff' } }}
        time="night"
        busy={false}
        romance={2}
        invites={outside}
        onGo={() => {}}
        onVenue={onVenue}
        onClose={() => {}}
      />,
    );
    expect(screen.getByRole('group', { name: '誘われています' }).textContent).toContain('サニーがナイトプールに誘っています');
    fireEvent.click(screen.getByRole('button', { name: 'サニーとナイトプールへ行く' }));
    expect(onVenue).toHaveBeenCalledWith('nightpool', 'P1');
  });
});
