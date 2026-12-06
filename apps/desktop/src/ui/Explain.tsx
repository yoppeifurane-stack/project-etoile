/**
 * The explanation of a screen (T11-09, docs/06 §3.1): folded under 「？ 説明」 on a portrait screen
 * (the rows come first), open on a wide one. The text itself is unchanged.
 * @see docs/06_ui_ux.md §3.1
 */
import type { ReactNode } from 'react';
import { t } from '../i18n/index.ts';
import { usePortrait } from './media.ts';

export function Explain({ children }: { children: ReactNode }) {
  const portrait = usePortrait();
  return (
    // A new element when the screen turns, so it opens or folds as the shape says.
    <details className="explain" open={!portrait} key={portrait ? 'p' : 'w'}>
      <summary>
        <span className="explain-mark" aria-hidden="true">
          ?
        </span>
        {t('common.explain')}
      </summary>
      <div className="explain-body">{children}</div>
    </details>
  );
}
