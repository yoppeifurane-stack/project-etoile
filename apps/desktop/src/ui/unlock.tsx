/**
 * The unlock ceremony of an imported picture (docs/02 §17.5, docs/06 §3.3, T21-02): when the user
 * takes in a base picture, an outfit, a memorial picture, a scene or study photo or a finished
 * collab picture, that picture fills the screen at the UNLOCK tier (`feel.json` `art_unlock`).
 * Several taken in at once: the first one big, the rest counted (「ほか n 枚」).
 * @see docs/02_gdd.md §17.5, docs/06_ui_ux.md §3.3
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { t } from '../i18n/index.ts';
import { Ceremony } from './Ceremony.tsx';

/** One unlock: the first picture's url and how many were taken in together. */
export interface UnlockNotice {
  readonly art: string;
  readonly count: number;
}

/**
 * The pictures that are new in a save: the hashes of the saved slots, in order and once each,
 * that the character never had before (a crop moved on the same picture is not an unlock).
 * @see docs/02 §17.5
 */
export function freshHashes(before: readonly { readonly hash: string }[], saved: readonly { readonly hash: string }[]): string[] {
  const had = new Set(before.map((x) => x.hash));
  const out: string[] = [];
  for (const { hash } of saved) if (!had.has(hash) && !out.includes(hash)) out.push(hash);
  return out;
}

/** The notice of the pictures taken in (none when nothing new). @see docs/02 §17.5 */
export function unlockOf(urls: readonly string[]): UnlockNotice | null {
  const art = urls[0];
  return art === undefined ? null : { art, count: urls.length };
}

const UnlockContext = createContext<(n: UnlockNotice | null) => void>(() => undefined);

/** Shows an unlock (a null notice does nothing). @see docs/06 §3.3 */
export const useUnlock = () => useContext(UnlockContext);

/** Holds the unlock on show over the whole app; a new unlock replaces the one on show. @see docs/06 §3.3 */
export function UnlockHost({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<(UnlockNotice & { id: number }) | null>(null);
  const show = useCallback((n: UnlockNotice | null) => {
    if (n) setShown((s) => ({ ...n, id: (s?.id ?? 0) + 1 }));
  }, []);
  const close = useCallback(() => setShown(null), []);
  const value = useMemo(() => show, [show]);
  return (
    <UnlockContext.Provider value={value}>
      {children}
      {shown && (
        <Ceremony
          key={shown.id}
          event="art_unlock"
          art={shown.art}
          title={t('unlock.title')}
          {...(shown.count > 1 ? { from: 0, to: shown.count - 1, unit: t('unlock.more') } : {})}
          onClose={close}
        />
      )}
    </UnlockContext.Provider>
  );
}
