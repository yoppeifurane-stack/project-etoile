/**
 * Enter/Space for a screen's 「次へ」 (T9-07): a part with no other keys renders this inside the box
 * whose buttons take their own keys when focused.
 * @see docs/06_ui_ux.md §7
 */
import type { RefObject } from 'react';
import { KEY_LAYER, stepKeys, useKeyLayer } from './keys.ts';

export function KeyNext({ box, onNext, priority = KEY_LAYER.screen }: { box: RefObject<HTMLElement | null>; onNext: () => void; priority?: number }) {
  useKeyLayer(priority, (e) => stepKeys(e, box.current, { next: onNext }));
  return null;
}
