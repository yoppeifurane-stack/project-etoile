/**
 * One screen of anything, in pages (ADR-015, docs/06 §9): on a portrait screen the content flows
 * into columns exactly as wide and as tall as the space left, and one column is shown at a time —
 * nothing scrolls. Below it, 「＜ 3/7 ＞」 (44 px buttons); a swipe sideways or ←→ turns the page.
 * Where `enabled` is false (the desktop, or inside another flow) the same elements just hold the
 * content, so the screen under it is not made again when it changes.
 * @see docs/06_ui_ux.md §9
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { KEY_LAYER, typing, useKeyLayer } from '../a11y/keys.ts';
import { t } from '../i18n/index.ts';
import { Icon } from './icons/Icon.tsx';

/** Inside a flow that pages: a flow inside it leaves the paging to it. */
export const InFlow = createContext(false);

/**
 * A screen that is one screen by itself (its own Pager, the stage, the learning session) tells the
 * section's flow not to page it: the flow only holds it at the height left.
 */
export const FlowControl = createContext<(fixed: boolean) => void>(() => {});

export function useOneScreen(on = true): void {
  const set = useContext(FlowControl);
  useLayoutEffect(() => {
    if (!on) return;
    set(true);
    return () => set(false);
  }, [set, on]);
}

/** A swipe to the next page: at least this far sideways (px), more sideways than up or down. */
export const SWIPE_PX = 50;

/** The page number, the arrows and the count; nothing when there is one page. */
export function PageBar({ page, pages, onPage, label }: { page: number; pages: number; onPage: (p: number) => void; label?: string }) {
  if (pages <= 1) return null;
  return (
    <div className="page-bar ds-pagenav" role="group" aria-label={label ?? t('pager.label')}>
      <button type="button" className="ds-page-prev" aria-label={t('pager.prev')} disabled={page <= 0} onClick={() => onPage(page - 1)}>
        <Icon name="chevronLeft" size={22} />
      </button>
      <span className="page-count" aria-live="polite">
        {t('pager.count', { n: page + 1, total: pages })}
      </span>
      <button type="button" className="ds-page-next" aria-label={t('pager.next')} disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
        <Icon name="chevronRight" size={22} />
      </button>
    </div>
  );
}

/** A sideways swipe on touch (not on a control that takes the finger itself). */
export function useSwipe(onSwipe: (dir: 1 | -1) => void) {
  const from = useRef<{ x: number; y: number } | null>(null);
  return {
    onPointerDown: (e: ReactPointerEvent) => {
      const el = e.target as Element;
      if (e.pointerType === 'mouse' || el.closest('input, select, textarea, [data-no-swipe]')) return;
      from.current = { x: e.clientX, y: e.clientY };
    },
    onPointerUp: (e: ReactPointerEvent) => {
      const f = from.current;
      from.current = null;
      if (!f) return;
      const dx = e.clientX - f.x;
      const dy = e.clientY - f.y;
      if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) onSwipe(dx < 0 ? 1 : -1);
    },
    onPointerCancel: () => {
      from.current = null;
    },
  };
}

/** ←→ turn the pages (below the screens' own keys, never while typing). */
export function usePageKeys(pages: number, page: number, onPage: (p: number) => void) {
  useKeyLayer(
    KEY_LAYER.screen - 0.5,
    (e) => {
      if (typing(e)) return 'pass';
      if (e.key === 'ArrowRight' && page < pages - 1) onPage(page + 1);
      else if (e.key === 'ArrowLeft' && page > 0) onPage(page - 1);
      else return 'pass';
      return 'taken';
    },
    pages > 1,
  );
}

export function PagedFlow({ children, enabled = true, className = '' }: { children: ReactNode; enabled?: boolean; className?: string }) {
  const outer = useContext(InFlow);
  const on = enabled && !outer;
  const view = useRef<HTMLDivElement>(null);
  const cols = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(0);

  const measure = useCallback(() => {
    const v = view.current;
    if (!v || !on) return;
    const w = v.clientWidth;
    if (!w) return;
    const n = Math.max(1, Math.round(v.scrollWidth / w));
    setPages(n);
    setPage((p) => Math.min(p, n - 1));
  }, [on]);

  useLayoutEffect(() => {
    if (!on) {
      setPages(1);
      setPage(0);
      return;
    }
    measure();
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(later) : null;
    if (view.current) ro?.observe(view.current);
    if (cols.current) ro?.observe(cols.current);
    const mo = typeof MutationObserver === 'function' ? new MutationObserver(later) : null;
    if (cols.current) mo?.observe(cols.current, { childList: true, subtree: true, characterData: true });
    return () => {
      cancelAnimationFrame(frame);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, [on, measure]);

  // The page shown: the view is moved by the program (it never scrolls by itself or by a finger).
  useEffect(() => {
    const v = view.current;
    if (v && on) v.scrollLeft = page * v.clientWidth;
  }, [page, pages, on]);

  const swipe = useSwipe((d) => setPage((p) => Math.min(pages - 1, Math.max(0, p + d))));
  usePageKeys(on ? pages : 1, page, setPage);

  return (
    <div className={`paged-flow ${on ? 'on' : 'off'} ${className}`}>
      <div
        ref={view}
        className="paged-flow-view"
        // A control focused on another page (Tab) brings its page in: follow it.
        onScroll={(e) => {
          const v = e.currentTarget;
          if (on && v.clientWidth) setPage(Math.round(v.scrollLeft / v.clientWidth));
        }}
        {...(on ? swipe : {})}
      >
        <div ref={cols} className="paged-flow-cols">
          <InFlow.Provider value={on || outer}>{children}</InFlow.Provider>
        </div>
      </div>
      {on && <PageBar page={page} pages={pages} onPage={setPage} />}
    </div>
  );
}
