/**
 * A full-screen panel (ADR-015, docs/06 §9): the title and a 44 px ✕ on top, the content below —
 * itself one screen, paged on a portrait screen, and a footer kept below the pages. On the desktop a panel in the middle. Esc or ✕
 * closes it; it is put on the body so nothing under it cuts it off.
 * @see docs/06_ui_ux.md §9
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { KEY_LAYER, useKeyLayer } from '../a11y/keys.ts';
import { t } from '../i18n/index.ts';
import { InFlow, PagedFlow } from './PagedFlow.tsx';
import { usePortrait } from './media.ts';

export function Sheet({
  title,
  onClose,
  children,
  footer,
  className = '',
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Kept below the pages (the panel's main button, T10-07). */
  footer?: ReactNode;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  // Paged on a portrait screen; on a wide one the panel scrolls inside (the desktop may scroll, ADR-015).
  const portrait = usePortrait();
  useKeyLayer(KEY_LAYER.modal, (e) => {
    if (e.key === 'Escape') {
      onClose();
      return 'taken';
    }
    return 'pass';
  });
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => before?.focus?.();
  }, []);
  return createPortal(
    <InFlow.Provider value={false}>
      <div className="sheet-backdrop" onClick={onClose} />
      <div ref={box} className={`sheet ${className}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <header className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="sheet-close" data-se="cancel" aria-label={t('sheet.close')} onClick={onClose}>
            ✕
          </button>
        </header>
        <PagedFlow enabled={portrait} className="sheet-body">{children}</PagedFlow>
        {footer && <footer className="sheet-foot">{footer}</footer>}
      </div>
    </InFlow.Provider>,
    document.body,
  );
}
