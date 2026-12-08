/**
 * The press conference after a game (T15-09, ADR-021, docs/06 §4.21): the reporter's French
 * question (🔊 when a voice is there) and three answers, once by default (three in the settings, T20-04); after each, whether it fit,
 * the translation and the answer that fit; at the end the right answers and the popularity. 「今回は
 * 出ない」 skips it (nothing lost).
 * @see docs/02_gdd.md §10.12 の7, docs/06_ui_ux.md §4.21
 */
import { useState } from 'react';
import type { PressResult, PressView } from '../ipc/protocol.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { Button } from '../ui/controls.tsx';
import { Icon } from '../ui/icons/index.ts';
import { t, type MessageKey } from '../i18n/index.ts';

/** The home's card: 「記者会見」, the result and the opponent. */
export function PressCard({ press, disabled, onOpen }: { press: PressView; disabled?: boolean; onOpen: () => void }) {
  return (
    <button type="button" className="press-card" disabled={disabled} onClick={onOpen}>
      <Icon name="bubble" size={20} />
      <span className="press-card-title">{t('press.card')}</span>
      <span className="press-card-how">{t(`press.result.${press.result}` as MessageKey, { opp: press.opponent, score: press.score })}</span>
    </button>
  );
}

/** The conference itself. */
export function PressConference({
  press,
  speak,
  onAnswer,
  onSkip,
  onClose,
}: {
  press: PressView;
  speak: ((text: string) => void) | null;
  onAnswer: (answers: readonly number[]) => Promise<PressResult>;
  onSkip: () => void;
  onClose: () => void;
}) {
  const [at, setAt] = useState(0);
  const [picks, setPicks] = useState<number[]>([]);
  const [result, setResult] = useState<PressResult | null>(null);
  const [busy, setBusy] = useState(false);
  const q = press.questions[at];
  const picked = picks[at];
  const done = picks.length === press.questions.length;
  const finish = () => {
    setBusy(true);
    void onAnswer(picks)
      .then(setResult)
      .finally(() => setBusy(false));
  };
  if (result)
    return (
      <Sheet title={t('press.title')} onClose={onClose} className="press-sheet" footer={<Button variant="primary" big onClick={onClose}>{t('press.close')}</Button>}>
        <p className="press-score">{t('press.score', { n: result.correct, of: press.questions.length })}</p>
        <p className="press-gain">{result.popularity > 0 ? t('press.gain', { n: result.popularity }) : t('press.noGain')}</p>
      </Sheet>
    );
  if (!q) return null;
  const chosen = q.answers.find((a) => a.index === picked);
  const right = q.answers.find((a) => a.right);
  return (
    <Sheet
      title={t('press.title')}
      onClose={onClose}
      className="press-sheet"
      footer={
        picked === undefined ? (
          <Button onClick={onSkip}>{t('press.skip')}</Button>
        ) : done ? (
          <Button variant="primary" big disabled={busy} onClick={finish}>
            {t('press.finish')}
          </Button>
        ) : (
          <Button variant="primary" big onClick={() => setAt(at + 1)}>
            {t('press.next')}
          </Button>
        )
      }
    >
      <p className="press-progress">{t('press.progress', { at: at + 1, of: press.questions.length })}</p>
      <div className="press-question">
        <p lang="fr">{q.textFr}</p>
        {speak && (
          <button type="button" className="learn-speak" onClick={() => speak(q.textFr)} aria-label={t('press.listen')}>
            🔊
          </button>
        )}
      </div>
      {picked !== undefined && <p className="press-ja">{q.textJa}</p>}
      <div className="press-answers">
        {q.answers.map((a) => (
          <button
            key={a.index}
            type="button"
            lang="fr"
            className={`press-answer${picked === undefined ? '' : a.right ? ' right' : a.index === picked ? ' wrong' : ''}`}
            disabled={picked !== undefined}
            onClick={() => setPicks([...picks, a.index])}
          >
            {a.textFr}
          </button>
        ))}
      </div>
      {chosen && (
        <p className={`press-verdict ${chosen.right ? 'right' : 'wrong'}`} role="status">
          {chosen.right ? t('press.right') : t('press.wrong')} {t('press.meaning', { ja: right?.textJa ?? '' })}
        </p>
      )}
    </Sheet>
  );
}
