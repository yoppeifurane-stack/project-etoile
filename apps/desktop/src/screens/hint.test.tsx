/** T6-06: a long press shows the hint (docs/06 §9). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Hint, LONG_PRESS_MS } from './Hint.tsx';

// jsdom has no PointerEvent: a MouseEvent with the pointer's type, as the browsers give it.
class FakePointerEvent extends MouseEvent {
  readonly pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerType = init.pointerType ?? '';
  }
}
(globalThis as { PointerEvent?: unknown }).PointerEvent ??= FakePointerEvent;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Hint (T6-06)', () => {
  it('a long touch shows the text, a short one does not, the next tap closes it; the mouse has the title', () => {
    vi.useFakeTimers();
    render(<Hint text="スピードスター：加速が速い">★ スピードスター</Hint>);
    const el = screen.getByTitle('スピードスター：加速が速い');
    fireEvent.pointerDown(el, { pointerType: 'touch' });
    act(() => vi.advanceTimersByTime(200));
    fireEvent.pointerUp(el, { pointerType: 'touch' });
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.pointerDown(el, { pointerType: 'touch' });
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(screen.getByRole('tooltip').textContent).toBe('スピードスター：加速が速い');
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.pointerDown(el, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
