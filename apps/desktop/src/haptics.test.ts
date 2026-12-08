/** The phone's haptics (T17-05): nothing on the desktop or in a browser; 「振動」 off stops it. */
import { afterEach, describe, expect, it } from 'vitest';
import { canVibrate, haptic, hapticsAsked, setHapticBackend } from './haptics.ts';

afterEach(() => {
  setHapticBackend(null);
  localStorage.clear();
});

describe('haptics (docs/06 §4.15)', () => {
  it('a browser (not the app on a phone) has none, and asking does nothing', () => {
    expect(canVibrate()).toBe(false);
    expect(() => haptic('RIGHT')).not.toThrow();
  });

  it('with the plugin: what is asked; a failing plugin never throws; 「振動」 off asks nothing', async () => {
    setHapticBackend(async () => {
      throw new Error('no plugin');
    });
    haptic('RIGHT');
    haptic('TOAST');
    expect(hapticsAsked()).toEqual(['RIGHT', 'TOAST']);
    localStorage.setItem('etoile.a11y', JSON.stringify({ vibrate: false }));
    haptic('STRONG');
    expect(hapticsAsked()).toEqual(['RIGHT', 'TOAST']);
  });
});
