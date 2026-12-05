/**
 * A list a page at a time (ADR-015, docs/06 §9): on a portrait screen as many rows as fit the
 * height left (measured, again when the window or the text size changes), 「＜ 3/7 ＞」 below, a
 * swipe or ←→ for the next. On the desktop every row, as before.
 * @see docs/06_ui_ux.md §9
 */
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { usePortrait } from './media.ts';
import { PageBar, usePageKeys, useSwipe } from './PagedFlow.tsx';

/** How many rows fit: the height left over a row's height (with the gap), at least one. */
export function rowsThatFit(height: number, rowHeight: number, gap = 0): number {
  if (height <= 0 || rowHeight <= 0) return 0;
  return Math.max(1, Math.floor((height + gap) / (rowHeight + gap)));
}

export function Pager<T>({
  items,
  render,
  keyOf,
  label,
  className = '',
  empty,
  paged,
  fallback = 10,
}: {
  items: readonly T[];
  render: (item: T, index: number) => ReactNode;
  keyOf: (item: T, index: number) => string;
  label?: string;
  className?: string;
  empty?: ReactNode;
  /** Page it even on the desktop (or never, false); by default on a portrait screen only. */
  paged?: boolean;
  /** Rows a page where nothing can be measured (the tests). */
  fallback?: number;
}) {
  const portrait = usePortrait();
  const on = paged ?? portrait;
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [per, setPer] = useState(fallback);
  const [page, setPage] = useState(0);

  const measure = useCallback(() => {
    const b = box.current;
    const l = list.current;
    if (!b || !l) return;
    const rows = [...l.children] as HTMLElement[];
    const rowH = rows.reduce((m, r) => Math.max(m, r.offsetHeight), 0);
    const gap = Number.parseFloat(getComputedStyle(l).rowGap) || 0;
    const n = rowsThatFit(b.clientHeight, rowH, gap);
    if (n > 0) setPer(n);
  }, []);

  useLayoutEffect(() => {
    if (!on) return;
    measure();
    let frame = 0;
    const ro =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
          })
        : null;
    if (box.current) ro?.observe(box.current);
    return () => {
      cancelAnimationFrame(frame);
      ro?.disconnect();
    };
  }, [on, measure, items.length]);

  const pages = on ? Math.max(1, Math.ceil(items.length / per)) : 1;
  const at = Math.min(page, pages - 1);
  const shown = on ? items.slice(at * per, at * per + per) : items;
  const swipe = useSwipe((d) => setPage(Math.min(pages - 1, Math.max(0, at + d))));
  usePageKeys(pages, at, setPage);

  if (items.length === 0) return <>{empty ?? null}</>;
  return (
    <div className={`pager ${on ? 'on' : 'off'} ${className}`} aria-label={label}>
      <div ref={box} className="pager-view" {...(on ? swipe : {})}>
        <ul ref={list} className="pager-list">
          {shown.map((x, i) => (
            <li key={keyOf(x, at * per + i)} className="pager-item">
              {render(x, at * per + i)}
            </li>
          ))}
        </ul>
      </div>
      <PageBar page={at} pages={pages} onPage={setPage} {...(label ? { label } : {})} />
    </div>
  );
}
