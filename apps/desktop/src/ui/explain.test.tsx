/** T11-09: a screen's explanation folds under 「？ 説明」 on a portrait screen, open on a wide one. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Explain } from './Explain.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const media = (portrait: boolean) =>
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: portrait && q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} }));

describe('Explain (T11-09)', () => {
  it('open on a wide screen, folded on a portrait one; the text is there either way', () => {
    media(false);
    const { container } = render(<Explain>本文</Explain>);
    expect((container.querySelector('details') as HTMLDetailsElement).open).toBe(true);
    expect(screen.getByText('説明')).toBeTruthy();
    cleanup();
    media(true);
    const again = render(<Explain>本文</Explain>);
    expect((again.container.querySelector('details') as HTMLDetailsElement).open).toBe(false);
    expect(screen.getByText('本文')).toBeTruthy();
  });
});
