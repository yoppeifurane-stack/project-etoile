/**
 * The letters on the learning screen (T15-03, docs/06 §4.21): 「手紙 n 通」 above the tabs; the
 * sheet lists them (title, who, the day), each read with the same answers as a locked scene.
 * @see docs/02_gdd.md §10.12 の2
 */
import { useState } from 'react';
import type { SceneLetterView } from '../ipc/protocol.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { Button } from '../ui/controls.tsx';
import { Icon } from '../ui/icons/index.ts';
import { t } from '../i18n/index.ts';
import relationshipJson from '../../../../content/relationship.json';

/** The answers that open a letter (`relationship.json` `letters.answers`; not from Topics.tsx, which imports the session). */
const LETTER_ANSWERS: number = relationshipJson.letters.answers;

export function LettersBar({ letters, onOpen }: { letters: readonly SceneLetterView[]; onOpen: (id: number) => void }) {
  const [open, setOpen] = useState(false);
  if (!letters.length) return null;
  return (
    <>
      <button type="button" className="letters-bar" onClick={() => setOpen(true)}>
        <Icon name="mail" size={18} /> {t('letters.count', { n: letters.length })}
      </button>
      {open && (
        <Sheet title={t('letters.heading')} onClose={() => setOpen(false)} className="letters-sheet">
          <p className="muted">{t('letters.smaller')}</p>
          <ul className="letters-list">
            {letters.map((l) => (
              <li key={l.id}>
                <span className="letters-title">{l.title}</span>
                <span className="muted">{t('letters.from', { name: l.who?.name ?? '', date: `${Number(l.date.slice(5, 7))}/${Number(l.date.slice(8, 10))}` })}</span>
                <Button
                  variant="primary"
                  onClick={() => {
                    setOpen(false);
                    onOpen(l.id);
                  }}
                >
                  {t('letters.open')}（{t('letters.unlock', { n: LETTER_ANSWERS })}）
                </Button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </>
  );
}
