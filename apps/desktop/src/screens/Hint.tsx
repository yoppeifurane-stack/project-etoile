/**
 * A hint that does not need a mouse (docs/06 §9, T6-06): the text is the element's title for the
 * mouse, and a long press (500 ms) shows it in a bubble for touch; the next tap closes it.
 * @see docs/06_ui_ux.md §9
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';

export const LONG_PRESS_MS = 500;

export function Hint({ text, className, children }: { text: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  useEffect(() => clear, []);
  return (
    <span
      className={className ? `hint ${className}` : 'hint'}
      title={text}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse') return;
        e.stopPropagation();
        clear();
        timer.current = setTimeout(() => setOpen(true), LONG_PRESS_MS);
      }}
      onPointerUp={clear}
      onPointerCancel={clear}
      onPointerLeave={clear}
      onContextMenu={(e) => {
        // A long press on a touch screen opens the context menu: the hint replaces it.
        if (open || timer.current) e.preventDefault();
      }}
    >
      {children}
      {open && (
        <span role="tooltip" className="hint-bubble">
          {text}
        </span>
      )}
    </span>
  );
}
