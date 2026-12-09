/**
 * The pair word book (ADR-021, T15-07, docs/06 §4.21): the words met in scenes with her, the newest
 * first — the word, its meaning, and the scene's title (her line under it).
 * @see docs/02_gdd.md §10.12 の5, docs/06_ui_ux.md §4.21
 */
import { useEffect, useState } from 'react';
import type { PairWord } from '@etoile/persistence';
import { t } from '../i18n/index.ts';

/** Her book; `load` reads learning.db. */
export function PairWordBook({ load }: { load: () => Promise<PairWord[]> }) {
  const [words, setWords] = useState<PairWord[] | null>(null);
  useEffect(() => {
    void load().then(setWords, () => setWords([]));
  }, [load]);
  if (!words) return <p className="muted">{t('app.loading')}</p>;
  if (!words.length) return <p className="pair-empty">{t('pairWords.empty')}</p>;
  return (
    <>
      <p className="help">{t('pairWords.count', { n: words.length })}</p>
      <ul className="pair-words" aria-label={t('pairWords.heading')}>
        {words.map((w) => (
          <li key={w.itemId}>
            <p className="pair-word">
              <b lang="fr">{w.lemma}</b> <span className="muted">{w.meanings.join('、')}</span>
            </p>
            <p className="pair-scene">{t('pairWords.scene', { title: w.sceneTitle })}</p>
            <p className="pair-line" data-dialogue>{w.line}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
