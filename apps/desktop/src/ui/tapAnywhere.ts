/**
 * A tap anywhere on the screen reads on (T12-17, docs/06 §4.0): in an event, a talk, the guide and
 * what came of an outing, not only the small ▼. Not on something pressable (a choice, a button, the
 * log, the auto, the menus, a link, a field, a sheet): those do their own thing. Right after a line
 * comes, a short wait, so one tap does not read two lines.
 * @see docs/06_ui_ux.md §4.0
 */
import { useEffect, useRef } from 'react';

/** The wait after a line comes before a tap reads on (ms). */
export const TAP_GUARD_MS = 250;

/** What a tap leaves alone: pressable parts, fields, sheets and the menus. */
const PRESSABLE = 'button, a, input, select, textarea, label, summary, [role="button"], [role="tab"], [role="radio"], [role="switch"], [role="dialog"], [role="menu"], .sheet, nav';

/** Whether a tap on `target` is a tap on the screen (not on something pressable). */
export function isPlainTap(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest(PRESSABLE) === null;
}

/**
 * Calls `onTap` for a plain tap anywhere while `enabled`; `step` changes with each line (the wait
 * starts again from it).
 */
export function useTapAnywhere(enabled: boolean, onTap: () => void, step: unknown): void {
  const since = useRef(0);
  const tap = useRef(onTap);
  tap.current = onTap;
  useEffect(() => {
    since.current = performance.now();
  }, [step]);
  useEffect(() => {
    if (!enabled) return;
    const on = (e: MouseEvent) => {
      if (e.button !== 0 || e.defaultPrevented || !isPlainTap(e.target)) return;
      if (performance.now() - since.current < TAP_GUARD_MS) return;
      tap.current();
    };
    document.addEventListener('click', on);
    return () => document.removeEventListener('click', on);
  }, [enabled]);
}
