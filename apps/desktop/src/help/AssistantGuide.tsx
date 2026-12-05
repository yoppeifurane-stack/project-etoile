/**
 * The assistant GM's guide (docs/02 §15, T7-04): her generated portrait and three lines at most,
 * read once. `variant="stage"` stands her on the stage (the picture and the dialogue box); the card
 * sits over a screen.
 * @see docs/02_gdd.md §15
 */
import { useRef, useState } from 'react';
import { KEY_LAYER, stepKeys, useKeyLayer } from '../a11y/keys.ts';
import type { ClubRef } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { Portrait } from '../players/Portrait.tsx';
import type { Appearance } from '@etoile/core';
import { TUTORIAL } from './glossary.ts';

const a = TUTORIAL.assistant;
const appearance = a.portrait.appearance as unknown as Appearance; // checked against the portrait's lists in the test

export function AssistantPortrait({ club, size }: { club: Pick<ClubRef, 'colors'>; size: number }) {
  return (
    <Portrait
      seed={a.portrait.seed}
      appearance={appearance}
      club={club}
      uniform="PRACTICE"
      size={size}
      label={a.nameJa}
    />
  );
}

export function AssistantGuide({
  lines,
  club,
  onDone,
  variant = 'card',
}: {
  lines: readonly string[];
  club: Pick<ClubRef, 'colors'>;
  onDone: () => void;
  variant?: 'card' | 'stage';
}) {
  // On the stage the lines come one by one (as an event's); on a card all at once.
  const [at, setAt] = useState(0);
  const last = variant === 'card' || at >= lines.length - 1;
  const shown = variant === 'card' ? lines : lines.slice(at, at + 1);
  const go = () => (last ? onDone() : setAt(at + 1));
  // Enter/Space reads on (T9-07): on the stage as a dialogue box; over a screen as the screen's own.
  const ref = useRef<HTMLDivElement>(null);
  useKeyLayer(variant === 'stage' ? KEY_LAYER.dialogue : KEY_LAYER.screen, (e) => stepKeys(e, ref.current, { next: go }));
  const box = (
    <div
      ref={ref}
      className={variant === 'stage' ? 'stage-dialogue guide-dialogue' : 'guide-text'}
      role="note"
      aria-label={t('guide.label', { name: a.nicknameJa })}
    >
      <p className="guide-speaker">
        {a.nicknameJa}
        <span className="guide-role">{a.roleJa}</span>
      </p>
      {shown.map((x) => (
        <p key={x} className="guide-line">
          {x}
        </p>
      ))}
      <div className="choices">
        <button type="button" className="primary" onClick={go}>
          {last ? t('guide.ok') : t('guide.next')}
        </button>
      </div>
    </div>
  );
  if (variant === 'stage') return box;
  return (
    <aside className="guide-card">
      <AssistantPortrait club={club} size={72} />
      {box}
    </aside>
  );
}
