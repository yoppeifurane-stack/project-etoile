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
  it('「経営」 is under 「他」 (T25-01): the full menu opens the contracts; the home leaves out the bar on a phone', () => {
    const onNavigate = vi.fn();
    const { container } = render(
      <Layout data={null} section="DASHBOARD" bare available={new Set<Section>(['DASHBOARD', 'CONTRACTS'])} onNavigate={onNavigate}>
        <p>main</p>
      </Layout>,
    );
    expect(container.querySelector('.layout')!.className).toContain('bare-home');
    fireEvent.click(within(screen.getByRole('navigation', { name: 'タブ' })).getByRole('button', { name: '他' }));
    fireEvent.click(screen.getByRole('button', { name: /CONTRACTS/ }));
    expect(onNavigate).toHaveBeenLastCalledWith('CONTRACTS');
  });
  it('one tab chosen: the section of the screen, or 「他」 for a section not on the tabs; icons on each (T11-01)', () => {
    const show = (section: Section) =>
      render(
        <Layout data={null} section={section} available={new Set<Section>(['DASHBOARD', 'CHARACTERS'])} onNavigate={() => {}}>
          <p>main</p>
        </Layout>,
      );
    show('MATCHES');
    let tabs = screen.getByRole('navigation', { name: 'タブ' });
    expect([...tabs.querySelectorAll('button.active')].map((b) => b.textContent)).toEqual(['試合']);
    expect(tabs.querySelectorAll('svg.icon')).toHaveLength(5);
    cleanup();
    show('CHARACTERS');
    tabs = screen.getByRole('navigation', { name: 'タブ' });
    expect([...tabs.querySelectorAll('button.active')].map((b) => b.textContent)).toEqual(['他']);
  });
  it('the bar has no empty fields and no button that cannot be pressed (T11-01)', () => {
    render(
      <Layout data={null} section="DASHBOARD" available={new Set<Section>(['DASHBOARD'])} onNavigate={() => {}} onHelp={() => {}}>
        <p>main</p>
      </Layout>,
    );
    const bar = document.querySelector('.topbar')!;
    expect(bar.textContent).not.toContain('—');
    expect(bar.querySelectorAll('button:disabled')).toHaveLength(0);
  });
});
