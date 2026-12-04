/** T6-06: the portrait screen's tabs (docs/06 §4.0, §9). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Layout, type Section } from './Layout.tsx';

afterEach(cleanup);

describe('Layout tabs (T6-06)', () => {
  it('home, team, games, learning; 「他」 opens the whole menu and a choice closes it', () => {
    const onNavigate = vi.fn();
    const { container } = render(
      <Layout data={null} section="DASHBOARD" available={new Set<Section>(['DASHBOARD', 'ROSTER', 'SETTINGS'])} onNavigate={onNavigate}>
        <p>main</p>
      </Layout>,
    );
    const tabs = within(screen.getByRole('navigation', { name: 'タブ' }));
    expect(tabs.getAllByRole('button').map((b) => b.textContent)).toEqual(['ホーム', 'チーム', '試合', '学習', '他']);
    fireEvent.click(tabs.getByRole('button', { name: 'チーム' }));
    expect(onNavigate).toHaveBeenLastCalledWith('ROSTER');
    const more = tabs.getByRole('button', { name: '他' });
    fireEvent.click(more);
    expect(container.querySelector('.layout')!.className).toContain('menu-open');
    expect(more.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /SETTINGS/ }));
    expect(onNavigate).toHaveBeenLastCalledWith('SETTINGS');
    expect(container.querySelector('.layout')!.className).not.toContain('menu-open');
  });
});
