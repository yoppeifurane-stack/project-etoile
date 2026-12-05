/** Accessibility (T7-05, docs/06 §7): the settings on the root, kept on the device; the keyboard. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { applyPrefs, DEFAULT_PREFS, loadPrefs } from './prefs.ts';
import { AccessibilitySettings } from './AccessibilitySettings.tsx';
import { HelpPanel } from '../help/HelpPanel.tsx';
import { Term } from '../help/Term.tsx';
import { Layout } from '../screens/Layout.tsx';

afterEach(() => {
  cleanup();
  localStorage.clear();
  applyPrefs(DEFAULT_PREFS);
});

describe('the accessibility settings (docs/06 §7)', () => {
  it('text size, zoom and less motion on the root, and the same at the next start', () => {
    render(<AccessibilitySettings />);
    const root = document.documentElement;
    fireEvent.change(screen.getByRole('combobox', { name: '文字の大きさ' }), {
      target: { value: 'L' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: '画面の拡大率' }), {
      target: { value: '130' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /動きを減らす/ }));
    expect(root.dataset['text']).toBe('L');
    expect(root.style.getPropertyValue('--ui-zoom')).toBe('1.3');
    expect(root.dataset['motion']).toBe('reduce');
    expect(loadPrefs()).toEqual({ text: 'L', zoom: 130, reduceMotion: true, stageEnter: false });
  });
  it('bad or missing storage gives the defaults', () => {
    localStorage.setItem('etoile.a11y', '{"text":"XL","zoom":300}');
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
    get.mockRestore();
  });
});

describe('the keyboard (docs/06 §7)', () => {
  it('a skip link to the screen; a term shows its explanation on focus', () => {
    render(
      <Layout data={null} section="ROSTER" available={new Set(['ROSTER'])} onNavigate={() => {}}>
        <Term>QB</Term>
      </Layout>,
    );
    expect(screen.getByRole('link', { name: '本文へ移動' }).getAttribute('href')).toBe('#main');
    expect(document.getElementById('main')).toBeTruthy();
    const term = screen.getByText('QB').closest('.term') as HTMLElement;
    expect(term.tabIndex).toBe(0);
    fireEvent.focus(term);
    expect(screen.getByRole('tooltip').textContent).toContain('司令塔');
    fireEvent.blur(term);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
  it('the help takes the focus and Escape closes it', () => {
    const close = vi.fn();
    render(
      <HelpPanel
        screen="ROSTER"
        club={{ colors: { primary: '#000', secondary: '#fff' } }}
        onClose={close}
      />,
    );
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(close).toHaveBeenCalled();
  });
});
