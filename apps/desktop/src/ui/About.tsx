/**
 * The 「？」 round button (きまり5, docs/06 §3.3): a screen's explanation behind it, in a sheet, so
 * the screen itself keeps short words and round numbers.
 * @see docs/06_ui_ux.md §3.3
 */
import { useState, type ReactNode } from 'react';
import { t } from '../i18n/index.ts';
import { tapProps } from './feel.ts';
import { Sheet } from './Sheet.tsx';

export function About({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="about-btn" aria-label={t('about.open', { title })} {...tapProps({ onClick: () => setOpen(true) })}>
        ？
      </button>
      {open && (
        <Sheet title={title} onClose={() => setOpen(false)} className="about-sheet">
          {children}
        </Sheet>
      )}
    </>
  );
}
