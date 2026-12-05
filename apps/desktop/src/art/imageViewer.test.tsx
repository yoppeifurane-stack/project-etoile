/** T9-10: the pictures full screen — zoom (wheel, pinch, double tap), drag while zoomed, ←→ and swipes, Esc and a tap to close. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ArtContext } from './library.ts';
import { clampView, ImageViewer, MAX_ZOOM, zoomAt } from './ImageViewer.tsx';

// jsdom has no PointerEvent: a mouse event with a pointer id and type stands in.
if (typeof window.PointerEvent === 'undefined') {
  class StandIn extends MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType ?? 'touch';
    }
  }
  (window as unknown as { PointerEvent: unknown }).PointerEvent = StandIn;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const lib = { url: (h: string) => `art://${h}`, servesCrops: false } as never;
const items = [
  { hash: 'a', label: 'メイン' },
  { hash: 'b', label: 'メイン・表情：笑顔' },
  { hash: 'c', label: 'カード絵・衣装：練習着' },
];

function open(start = 0) {
  const onClose = vi.fn();
  render(
    <ArtContext.Provider value={lib}>
      <button type="button">before</button>
      <ImageViewer items={items} start={start} onClose={onClose} />
    </ArtContext.Provider>,
  );
  return onClose;
}
const pic = () => screen.getByRole('dialog').querySelector('img')!;
const zoomOf = () => Number(/scale\(([\d.]+)\)/.exec(pic().style.transform)?.[1]);
const viewer = () => screen.getByRole('dialog');
const tap = (x: number, y: number, id = 1) => {
  fireEvent.pointerDown(viewer(), { pointerId: id, clientX: x, clientY: y });
  fireEvent.pointerUp(viewer(), { pointerId: id, clientX: x, clientY: y });
};

describe('the zoom and the bounds', () => {
  it('zooms about a point, never under fit or over the maximum, and keeps the picture on screen', () => {
    const v = zoomAt({ zoom: 1, x: 0, y: 0 }, 2, 100, 0, 1000, 800);
    expect(v).toEqual({ zoom: 2, x: -100, y: 0 });
    expect(zoomAt(v, 0.5, 0, 0, 1000, 800)).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(zoomAt(v, 99, 0, 0, 1000, 800).zoom).toBe(MAX_ZOOM);
    expect(clampView({ zoom: 2, x: 9999, y: -9999 }, 1000, 800)).toEqual({ zoom: 2, x: 500, y: -400 });
  });
});

describe('the viewer (T9-10)', () => {
  it('opens at the picture asked, full screen, with its name; ←→ go through them; Esc closes', () => {
    const onClose = open(1);
    expect(viewer().getAttribute('aria-label')).toBe('メイン・表情：笑顔（全画面）');
    expect(pic().getAttribute('src')).toBe('art://b');
    expect(screen.getByText('2 / 3')).toBeTruthy();
    expect(document.activeElement).toBe(viewer());
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(pic().getAttribute('src')).toBe('art://c');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(pic().getAttribute('src')).toBe('art://c');
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(pic().getAttribute('src')).toBe('art://a');
    expect(screen.queryByRole('button', { name: '前の画像' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '次の画像' }));
    expect(pic().getAttribute('src')).toBe('art://b');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the wheel zooms in and out; dragging moves the zoomed picture; a swipe while fitted goes on', () => {
    open();
    fireEvent.wheel(viewer(), { deltaY: -100, clientX: 512, clientY: 384 });
    expect(zoomOf()).toBeCloseTo(1.2);
    fireEvent.wheel(viewer(), { deltaY: 500, clientX: 512, clientY: 384 });
    expect(zoomOf()).toBe(1);
    fireEvent.wheel(viewer(), { deltaY: -500, clientX: 512, clientY: 384 });
    expect(zoomOf()).toBe(2);
    fireEvent.pointerDown(viewer(), { pointerId: 1, clientX: 500, clientY: 400 });
    fireEvent.pointerMove(viewer(), { pointerId: 1, clientX: 560, clientY: 380 });
    fireEvent.pointerUp(viewer(), { pointerId: 1, clientX: 560, clientY: 380 });
    expect(pic().style.transform).toBe('translate(60px, -20px) scale(2)');
    // Zoomed, a drag is not a swipe.
    expect(pic().getAttribute('src')).toBe('art://a');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(zoomOf()).toBe(1); // the next one is fitted
    fireEvent.pointerDown(viewer(), { pointerId: 2, clientX: 600, clientY: 400 });
    fireEvent.pointerMove(viewer(), { pointerId: 2, clientX: 450, clientY: 410 });
    fireEvent.pointerUp(viewer(), { pointerId: 2, clientX: 450, clientY: 410 });
    expect(pic().getAttribute('src')).toBe('art://c');
  });

  it('a pinch zooms', () => {
    open();
    fireEvent.pointerDown(viewer(), { pointerId: 1, clientX: 462, clientY: 384 });
    fireEvent.pointerDown(viewer(), { pointerId: 2, clientX: 562, clientY: 384 });
    fireEvent.pointerMove(viewer(), { pointerId: 2, clientX: 662, clientY: 384 });
    expect(zoomOf()).toBeCloseTo(2);
    fireEvent.pointerUp(viewer(), { pointerId: 2, clientX: 662, clientY: 384 });
    fireEvent.pointerUp(viewer(), { pointerId: 1, clientX: 462, clientY: 384 });
    expect(zoomOf()).toBeCloseTo(2);
  });

  it('a double tap zooms in and back; a single tap closes (after the double tap could come)', () => {
    vi.useFakeTimers();
    const onClose = open();
    tap(512, 384);
    tap(512, 384);
    expect(zoomOf()).toBe(2.5);
    act(() => void vi.advanceTimersByTime(400));
    expect(onClose).not.toHaveBeenCalled();
    tap(512, 384);
    tap(512, 384);
    expect(zoomOf()).toBe(1);
    act(() => void vi.advanceTimersByTime(400));
    tap(300, 300);
    expect(onClose).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(400));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the caption and buttons fade when nothing moves, and come back on a move', () => {
    vi.useFakeTimers();
    open();
    expect(viewer().className).not.toContain('quiet');
    act(() => void vi.advanceTimersByTime(2000));
    expect(viewer().className).toContain('quiet');
    fireEvent.pointerMove(viewer(), { pointerId: 9, pointerType: 'mouse', clientX: 1, clientY: 1 });
    expect(viewer().className).not.toContain('quiet');
  });
});
