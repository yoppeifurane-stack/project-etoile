/** T11-04: the new game's main step, and the screen while the league is made (docs/06 §2). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NewGame } from './NewGame.tsx';
import { CharacterSettings, type CharacterChoice } from './CharacterSettings.tsx';

afterEach(cleanup);

describe('new game (T11-04)', () => {
  it('the start is the big main step; while the league is made a screen says so', () => {
    const props = { city: 'Las Vegas', defaultNickname: 'Étoiles', onStart: () => {}, onBack: () => {} };
    render(<NewGame {...props} busy={false} />);
    expect(screen.getByRole('button', { name: 'この設定で始める' }).classList.contains('main-action')).toBe(true);
    expect(screen.queryByRole('status')).toBeNull();
    cleanup();
    render(<NewGame {...props} busy />);
    const status = screen.getByRole('status');
    expect(status.textContent).toContain('リーグを作っています…');
    expect(status.textContent).toContain('Las Vegas Étoiles');
    expect(status.querySelector('.creating-bar')).toBeTruthy();
  });
  it('T12-16: the difficulty is a switch of four with the chosen one\'s line; no radio buttons', () => {
    const started: unknown[] = [];
    render(<NewGame city="Las Vegas" defaultNickname="Étoiles" busy={false} onStart={(c) => started.push(c)} onBack={() => {}} />);
    expect(document.querySelector('input[type="radio"], select')).toBeNull();
    const group = screen.getByRole('radiogroup', { name: '難易度' });
    expect(within(group).getAllByRole('radio')).toHaveLength(4);
    expect(within(group).getByRole('radio', { name: 'Normal' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('開始資金 $50M・標準')).toBeTruthy();
    fireEvent.click(within(group).getByRole('radio', { name: 'Legend' }));
    expect(screen.getByText(/開始資金 \$15M/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'この設定で始める' }));
    expect(started).toMatchObject([{ difficulty: 'LEGEND', nickname: 'Étoiles' }]);
  });
  it('T12-16: the character settings are switches; the partners show with romance 「あり」', () => {
    const got: CharacterChoice[] = [];
    const value: CharacterChoice = { fanService: 1, romance: 1, display: 'FULL', partners: 'MANY' };
    const { rerender } = render(<CharacterSettings value={value} onChange={(v) => got.push(v)} />);
    expect(screen.queryByRole('radiogroup', { name: '交際相手' })).toBeNull();
    expect(screen.getByText('私服での照れ、軽いハプニングまで。')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('radiogroup', { name: '恋愛' })).getByRole('radio', { name: 'あり' }));
    expect(got.at(-1)).toEqual({ ...value, romance: 2 });
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'ファンサービス' })).getByRole('radio', { name: '多め' }));
    expect(got.at(-1)).toEqual({ ...value, fanService: 3 });
    rerender(<CharacterSettings value={{ ...value, romance: 2 }} busy onChange={(v) => got.push(v)} />);
    const partners = screen.getByRole('radiogroup', { name: '交際相手' });
    expect((within(partners).getByRole('radio', { name: '1人まで' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
