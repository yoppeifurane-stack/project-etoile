import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FxPlayer, fxQueue, BANNER_MS } from './FxPlayer.tsx';
import { director } from './director.ts';
import { milestones } from '../stage/Stage.tsx';
import ja from '../i18n/ja.json';
import vocabulary from '../../../../content/assets/vocabulary.json';

afterEach(() => {
  cleanup();
  for (const f of fxQueue.get()) fxQueue.done(f.id);
  vi.useRealTimers();
});

describe('the effects (AS-09)', () => {
  it('a banner when there is no video; it goes by itself', () => {
    vi.useFakeTimers();
    render(<FxPlayer />);
    act(() => fxQueue.play({ key: 'touchdown' }));
    expect(screen.getByRole('status').textContent).toBe('タッチダウン！');
    act(() => {
      vi.advanceTimersByTime(BANNER_MS + 10);
    });
    expect(screen.queryByRole('status')).toBeNull();
  });
  it('a video once without sound; a failed one is reported and becomes the banner', () => {
    const fail = vi.spyOn(director, 'fail');
    const { container } = render(<FxPlayer />);
    act(() => fxQueue.play({ key: 'win', url: '/assets/fx/win.mp4', file: 'fx/win.mp4', poster: '/assets/fx/win.webp' }));
    const video = container.querySelector('video')!;
    expect(video.muted).toBe(true);
    fireEvent.error(video);
    expect(fail).toHaveBeenCalledWith('fx/win.mp4');
    expect(screen.getByRole('status').textContent).toBe('勝利！');
    fail.mockRestore();
  });
  it('reduced motion: the banner instead of the video', () => {
    const mm = vi.spyOn(globalThis, 'matchMedia' as never).mockImplementation((() => ({ matches: true })) as never);
    const { container } = render(<FxPlayer />);
    act(() => fxQueue.play({ key: 'win', url: '/assets/fx/win.mp4', file: 'fx/win.mp4' }));
    expect(container.querySelector('video')).toBeNull();
    expect(screen.getByRole('status')).toBeTruthy();
    mm.mockRestore();
  });
  it('every effect has a banner text; the milestones of an outcome', () => {
    for (const k of vocabulary.fx.events) expect((ja as Record<string, string>)[`fx.${k}`], k).toBeTruthy();
    const line = (over: object) => ({ kind: 'AFFINITY', name: 'x', points: 1, levelUp: false, level: 1, ...over }) as never;
    expect(milestones({ reply: [], lines: [line({ levelUp: true }), line({ kind: 'KNACK' })] } as never)).toEqual(['level_up', 'knack']);
    expect(milestones({ reply: [], lines: [line({})] } as never)).toEqual([]);
  });
});
