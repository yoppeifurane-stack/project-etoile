/** T21-02 (docs/02 §17.5, docs/06 §3.3): the unlock ceremony of an imported picture. */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { resetFelt, feltLog } from './feel.ts';
import { freshHashes, unlockOf, UnlockHost, useUnlock } from './unlock.tsx';

afterEach(() => {
  cleanup();
  resetFelt();
});

describe('unlock ceremony (T21-02)', () => {
  it('counts only pictures the character never had, once each', () => {
    const before = [{ hash: 'a' }, { hash: 'b' }];
    expect(freshHashes(before, [{ hash: 'a' }, { hash: 'c' }, { hash: 'c' }, { hash: 'd' }])).toEqual(['c', 'd']);
    // A crop moved on the same picture is no unlock.
    expect(freshHashes(before, [{ hash: 'a' }, { hash: 'a' }])).toEqual([]);
  });

  it('makes the notice of the first picture and the count', () => {
    expect(unlockOf([])).toBeNull();
    expect(unlockOf(['x.png', 'y.png', 'z.png'])).toEqual({ art: 'x.png', count: 3 });
  });

  it('shows the first picture at the UNLOCK tier, the rest counted, a tap closes it', () => {
    let show: ReturnType<typeof useUnlock> = () => undefined;
    const Probe = () => {
      show = useUnlock();
      return null;
    };
    const view = render(
      <UnlockHost>
        <Probe />
      </UnlockHost>,
    );
    act(() => show(null));
    expect(view.container.querySelector('.ceremony')).toBeNull();
    act(() => show({ art: 'x.png', count: 3 }));
    const c = view.container.querySelector('.ceremony-unlock');
    expect(c?.getAttribute('data-tier')).toBe('UNLOCK');
    expect(c?.querySelector('img')?.getAttribute('src')).toBe('x.png');
    expect(c?.querySelector('.ceremony-more')).not.toBeNull();
    expect(feltLog().some((f) => f.event === 'art_unlock')).toBe(true);
    fireEvent.click(c!);
    expect(view.container.querySelector('.ceremony')).toBeNull();
    // One picture: no count.
    act(() => show({ art: 'y.png', count: 1 }));
    expect(view.container.querySelector('.ceremony-more')).toBeNull();
  });
});
