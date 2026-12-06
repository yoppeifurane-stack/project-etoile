/** T11-04: the new game's main step, and the screen while the league is made (docs/06 §2). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NewGame } from './NewGame.tsx';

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
});
