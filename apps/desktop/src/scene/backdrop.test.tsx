import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SceneBackdrop, BACKDROP_FADE } from './SceneBackdrop.tsx';
import { director } from './director.ts';
import { sceneBackground } from '../stage/background.ts';

describe('the backdrop (AS-08)', () => {
  it('a new picture fades in over the old one, then the old one goes', () => {
    vi.useFakeTimers();
    const { container, rerender } = render(<SceneBackdrop css="red" />);
    expect(container.querySelectorAll('.backdrop-layer').length).toBe(1);
    rerender(<SceneBackdrop css='url("/assets/bg/cafe_day.webp") center / cover' file="bg/cafe_day.webp" url="/assets/bg/cafe_day.webp" />);
    const layers = container.querySelectorAll('.backdrop-layer');
    expect(layers.length).toBe(2);
    expect(layers[1]!.className).toContain('backdrop-in');
    act(() => {
      vi.advanceTimersByTime(BACKDROP_FADE + 60);
    });
    expect(container.querySelectorAll('.backdrop-layer').length).toBe(1);
    vi.useRealTimers();
  });
  it('a picture that fails to load is reported to the director', () => {
    const fail = vi.spyOn(director, 'fail');
    const { container } = render(<SceneBackdrop css="x" file="bg/cafe_day.webp" url="/assets/bg/cafe_day.webp" />);
    fireEvent.error(container.querySelector('img')!);
    expect(fail).toHaveBeenCalledWith('bg/cafe_day.webp');
    fail.mockRestore();
  });
  it('the last fallback: the place with the club colour from below', () => {
    const css = sceneBackground({ location: 'cafe', time: 'day', weather: 'clear' }, undefined, '#112233');
    expect(css).toContain('#11223366');
    expect(css).toContain('linear-gradient(180deg, #efd9c2, #8c5e3c)');
    expect(sceneBackground({ location: 'cafe', time: 'day', weather: 'clear' }, undefined, 'red')).not.toContain('red');
  });
  it('a portrait picture on a landscape screen: full height in the middle, the sides blurred (AS-12)', () => {
    const url = '/assets/bg/cafe_day.webp';
    const css = sceneBackground({ location: 'cafe', time: 'day', weather: 'clear' }, url, undefined, 'pillar');
    expect(css).toBe(`url("${url}") center / contain no-repeat`);
    expect(sceneBackground({ location: 'cafe', time: 'day', weather: 'clear' }, url)).toBe(`url("${url}") center / cover`);
    const { container, rerender } = render(<SceneBackdrop css={css} file="bg/cafe_day.webp" url={url} fit="pillar" />);
    const layer = container.querySelector('.backdrop-layer')!;
    expect(layer.getAttribute('data-fit')).toBe('pillar');
    expect((container.querySelector('.backdrop-fill') as HTMLElement).style.backgroundImage).toContain(url);
    expect(container.querySelector('.backdrop-pillar')).toBeTruthy();
    // cover: the picture itself, no blurred sides
    rerender(<SceneBackdrop css={`url("${url}") center / cover`} file="bg/cafe_day.webp" url={url} fit="cover" />);
    expect(container.querySelector('.backdrop-in')!.getAttribute('data-fit')).toBe('cover');
    expect(container.querySelector('.backdrop-in .backdrop-fill')).toBeNull();
  });
});
