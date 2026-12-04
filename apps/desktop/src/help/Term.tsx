/**
 * A term with its explanation on hover (a long press on a touch screen): docs/02 §15, docs/06 §8.
 * A word not in the glossary is shown as it is.
 * @see docs/06_ui_ux.md §8
 */
import type { ReactNode } from 'react';
import { Hint } from '../screens/Hint.tsx';
import { t } from '../i18n/index.ts';
import { findTerm } from './glossary.ts';

export function Term({ id, children }: { id?: string; children: ReactNode }) {
  const term = findTerm(id ?? (typeof children === 'string' ? children : ''));
  if (!term) return <>{children}</>;
  return (
    <Hint className="term" focusable text={t('glossary.hint', { term: term.term, text: term.text })}>
      {children}
    </Hint>
  );
}
