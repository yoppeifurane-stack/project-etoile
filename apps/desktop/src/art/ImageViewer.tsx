/**
 * The pictures full screen (T9-10, docs/11 §9.1.1): fitted to the screen; zoomed with the wheel, a
 * pinch or a double tap; dragged about while zoomed; ←→ or a swipe for the one before or after;
 * Esc or a tap to close. The caption and the buttons fade out and come back on a move.
 * @see docs/11_art_pipeline.md §9.1.1
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { createPortal } from 'react-dom';
import { KEY_LAYER, useKeyLayer } from '../a11y/keys.ts';
import { t } from '../i18n/index.ts';
import { useArt, wholeUrl } from './library.ts';

export interface ViewerItem {
  readonly hash: string;
  /** The variant's name or the picture's caption. */
  readonly label: string;
  /** Where it is served from when not the art library (a collab picture, T12-10). */
  readonly url?: string;
}

/** The zoom's bounds and the double tap's zoom. */
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 6;
export const TAP_ZOOM = 2.5;
/** A tap: moved less than this (px) and let go within TAP_MS; two taps within TAP_MS are a double tap. */
const TAP_PX = 10;
const TAP_MS = 300;
/** A swipe to the one before or after (px, while not zoomed). */
const SWIPE_PX = 50;
/** The caption fades after this long without a move (ms). */
const UI_MS = 1800;

interface View {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
}
const FIT: View = { zoom: 1, x: 0, y: 0 };

/** Keeps the picture from being dragged off the screen: at most half the zoomed overflow each way. */
export function clampView(v: View, width: number, height: number): View {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom));
  const mx = ((zoom - 1) * width) / 2;
  const my = ((zoom - 1) * height) / 2;
  // `+ 0` turns -0 into 0.
  return { zoom, x: Math.min(mx, Math.max(-mx, v.x)) + 0, y: Math.min(my, Math.max(-my, v.y)) + 0 };
}

/** Zooms to `zoom` keeping the point `(px, py)` (from the screen's centre) where it is. */
export function zoomAt(v: View, zoom: number, px: number, py: number, width: number, height: number): View {
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
  const k = z / v.zoom;
  return clampView({ zoom: z, x: px - (px - v.x) * k, y: py - (py - v.y) * k }, width, height);
}

export function ImageViewer({ items, start, onClose }: { items: readonly ViewerItem[]; start: number; onClose: () => void }) {
  const lib = useArt();
  const [at, setAt] = useState(Math.min(Math.max(0, start), items.length - 1));
  const [view, setView] = useState<View>(FIT);
  const [ui, setUi] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ x: number; y: number; time: number; moved: boolean; view: View; pinch?: { dist: number; zoom: number } } | null>(null);
  const lastTap = useRef<{ time: number; x: number; y: number } | null>(null);
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const uiTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const item = items[at];

  const size = () => {
    const r = box.current?.getBoundingClientRect();
    return { w: r?.width || window.innerWidth, h: r?.height || window.innerHeight, left: r?.left ?? 0, top: r?.top ?? 0 };
  };
  const fromCentre = (cx: number, cy: number) => {
    const s = size();
    return { px: cx - s.left - s.w / 2, py: cy - s.top - s.h / 2, ...s };
  };
  const wake = useCallback(() => {
    setUi(true);
    if (uiTimer.current) clearTimeout(uiTimer.current);
    uiTimer.current = setTimeout(() => setUi(false), UI_MS);
  }, []);
  // The focus moves into the viewer (a screen reader reads it) and back where it was when it closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    wake();
    return () => {
      if (uiTimer.current) clearTimeout(uiTimer.current);
      if (closing.current) clearTimeout(closing.current);
    };
  }, [wake]);
  const go = useCallback(
    (d: number) => {
      const n = at + d;
      if (n < 0 || n >= items.length) return;
      setAt(n);
      setView(FIT);
      wake();
    },
    [at, items.length, wake],
  );

  // The keys above every screen: ←→, Esc; the rest stay with the viewer (nothing reaches the screen under it).
  useKeyLayer(KEY_LAYER.modal, (e) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'ArrowRight') go(1);
    else if (e.key === '+' || e.key === '=') setView((v) => zoomAt(v, v.zoom * 1.5, 0, 0, size().w, size().h));
    else if (e.key === '-') setView((v) => zoomAt(v, v.zoom / 1.5, 0, 0, size().w, size().h));
    else if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ') return 'native';
    else return 'taken';
    wake();
    return 'taken';
  });

  const onWheel = (e: ReactWheelEvent) => {
    const { px, py, w, h } = fromCentre(e.clientX, e.clientY);
    // A notch (about 100) zooms by a fifth; a trackpad's small steps zoom smoothly.
    const factor = Math.max(0.5, Math.min(2, 1 - e.deltaY / 500));
    setView((v) => zoomAt(v, v.zoom * factor, px, py, w, h));
    wake();
  };

  const onDown = (e: ReactPointerEvent) => {
    if ((e.target as Element).closest('button')) return;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const ps = [...pointers.current.values()];
    if (ps.length === 2) {
      const [a, b] = ps as [{ x: number; y: number }, { x: number; y: number }];
      gesture.current = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, time: e.timeStamp, moved: true, view, pinch: { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: view.zoom } };
    } else if (ps.length === 1) gesture.current = { x: e.clientX, y: e.clientY, time: e.timeStamp, moved: false, view };
    wake();
  };

  const onMove = (e: ReactPointerEvent) => {
    if (!pointers.current.has(e.pointerId)) {
      if (e.pointerType === 'mouse') wake();
      return;
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    const ps = [...pointers.current.values()];
    const { w, h } = size();
    if (g.pinch && ps.length >= 2) {
      const [a, b] = ps as [{ x: number; y: number }, { x: number; y: number }];
      const { px, py } = fromCentre(g.x, g.y);
      const zoom = (g.pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / g.pinch.dist;
      setView(zoomAt(g.view, zoom, px, py, w, h));
      return;
    }
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (Math.abs(dx) > TAP_PX || Math.abs(dy) > TAP_PX) g.moved = true;
    if (g.view.zoom > 1) setView(clampView({ ...g.view, x: g.view.x + dx, y: g.view.y + dy }, w, h));
  };

  const onUp = (e: ReactPointerEvent) => {
    if (!pointers.current.delete(e.pointerId)) return;
    const g = gesture.current;
    if (pointers.current.size > 0) {
      // One finger of a pinch let go: the other carries on as a drag from here.
      const [rest] = [...pointers.current.values()];
      if (rest) gesture.current = { x: rest.x, y: rest.y, time: e.timeStamp, moved: true, view };
      return;
    }
    gesture.current = null;
    if (!g) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (g.moved) {
      if (!g.pinch && g.view.zoom === 1 && Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
      return;
    }
    if (e.timeStamp - g.time > TAP_MS * 2) return;
    // A tap: the second within TAP_MS zooms in (or back to fit); a single one closes.
    const last = lastTap.current;
    if (last && e.timeStamp - last.time < TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < TAP_PX * 3) {
      lastTap.current = null;
      if (closing.current) clearTimeout(closing.current);
      closing.current = null;
      const { px, py, w, h } = fromCentre(e.clientX, e.clientY);
      setView((v) => (v.zoom > 1 ? FIT : zoomAt(v, TAP_ZOOM, px, py, w, h)));
      return;
    }
    lastTap.current = { time: e.timeStamp, x: e.clientX, y: e.clientY };
    if (closing.current) clearTimeout(closing.current);
    closing.current = setTimeout(() => {
      closing.current = null;
      onClose();
    }, TAP_MS);
  };

  if (!item) return null;
  return createPortal(
    <div
      ref={box}
      tabIndex={-1}
      className={`image-viewer ${ui ? '' : 'quiet'}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('viewer.label', { name: item.label })}
      onWheel={onWheel}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      <img
        key={item.hash}
        className="image-viewer-img"
        src={item.url ?? wholeUrl(lib, item.hash)}
        alt={item.label}
        draggable={false}
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
      />
      <div className="image-viewer-ui">
        <p className="image-viewer-caption">
          {item.label}
          {items.length > 1 && <span className="muted"> {t('viewer.count', { n: at + 1, total: items.length })}</span>}
        </p>
        <button type="button" className="image-viewer-close" aria-label={t('viewer.close')} onClick={onClose}>
          ×
        </button>
        {at > 0 && (
          <button type="button" className="image-viewer-prev" aria-label={t('viewer.prev')} onClick={() => go(-1)}>
            ‹
          </button>
        )}
        {at < items.length - 1 && (
          <button type="button" className="image-viewer-next" aria-label={t('viewer.next')} onClick={() => go(1)}>
            ›
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
