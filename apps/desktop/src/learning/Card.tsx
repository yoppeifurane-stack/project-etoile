/**
 * The parts of a learning card (T9-03, docs/06 §4.15): a noun's gender badge and the answer
 * laid out (the verdict and the points, the word with its sound and kind, the meaning, the example).
 * @see docs/06_ui_ux.md §4.15
 */
import { withArticle, type Verdict, type VocabItem } from '@etoile/learning';
import type { ReviewOutcome } from '@etoile/persistence';
import { t, type MessageKey } from '../i18n/index.ts';

const tk = (k: string) => t(k as MessageKey);
/** Points with one decimal when they have one. */
export const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** A noun's gender by a colour, a symbol and a word (never the colour alone, docs/06 §7). */
export function GenderBadge({ gender }: { gender: 'm' | 'f' }) {
  return <span className={`learn-gender ${gender}`}>{tk(`learn.genderBadge.${gender}`)}</span>;
}

/** Who said the word in a scene with her (the pair word book, T15-07). */
export interface Said {
  readonly speaker: string;
  readonly line: string;
}

/**
 * After an answer (T9-03): the verdict and the points, the word, its meaning, its example — or,
 * when a character said the word in a scene, 「ソフィーがこう言った：…」 instead (T15-07).
 */
export function Feedback({ item, verdict, outcome, say, said }: { item: VocabItem; verdict: Verdict; outcome: ReviewOutcome | null; say: ((text: string) => void) | null; said?: Said | undefined }) {
  const word = withArticle(item);
  return (
    <div className={`learn-feedback ${verdict.toLowerCase()}`} role="status">
      <div className="learn-verdict">
        <strong>{tk(`learn.verdict.${verdict}`)}</strong>
        {outcome && (
          <span className="learn-points">{outcome.earned > 0 ? t('learn.earned', { n: fmt(outcome.earned) }) : outcome.points > 0 ? t('learn.displayOnly') : t('learn.practice')}</span>
        )}
      </div>
      <p className="learn-entry">
        <span lang="fr" className="learn-entry-word">
          {word}
        </span>
        {say && (
          <button type="button" className="learn-speak" onClick={() => say(word)} aria-label={t('learn.playWord')}>
            🔊
          </button>
        )}
      </p>
      <p className="learn-entry-info">
        {item.ipa && <span className="learn-ipa">/{item.ipa}/</span>}
        <span className="learn-pos">{tk(`learn.pos.${item.pos}`)}</span>
        {item.gender && <GenderBadge gender={item.gender} />}
      </p>
      <p className="learn-meaning">{item.meanings.join('、')}</p>
      {item.feminine && <p className="learn-feminine">{t('learn.feminine', { w: item.feminine })}</p>}
      {said ? (
        <div className="learn-example learn-said" data-dialogue>
          <p className="learn-said-who">{t('pairWords.said', { name: said.speaker })}</p>
          <p>{said.line}</p>
        </div>
      ) : item.exampleFr && (
        <div className="learn-example" data-content>
          <p>
            <span lang="fr">{item.exampleFr}</span>{' '}
            {say && (
              <button type="button" className="learn-speak" onClick={() => say(item.exampleFr!)} aria-label={t('learn.playExample')}>
                🔊
              </button>
            )}
          </p>
          <p className="learn-example-ja">{item.exampleJa}</p>
        </div>
      )}
      {item.notes && <p className="note" data-content>{item.notes}</p>}
    </div>
  );
}
