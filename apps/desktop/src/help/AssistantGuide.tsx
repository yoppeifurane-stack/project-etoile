/**
 * The assistant GM's guide (docs/02 §15, T7-04): her picture (the one imported in the staff panel,
 * T9-08, else the generated portrait) and three lines at most, read once. `variant="stage"` stands her on the stage (the picture and the dialogue box); the card
 * sits over a screen.
 * @see docs/02_gdd.md §15
 */
import { useEffect, useRef, useState } from 'react';
import { useTapAnywhere } from '../ui/tapAnywhere.ts';
import { KEY_LAYER, stepKeys, useKeyLayer } from '../a11y/keys.ts';
import type { ClubRef } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { PlayerPicture, Portrait } from '../players/Portrait.tsx';
import type { Appearance } from '@etoile/core';
import { useArt, wholeUrl } from '../art/library.ts';
import { TUTORIAL } from './glossary.ts';
import { assistantArt, useAssistantPresets } from './assistantArt.ts';
import { Showcase } from '../stage/Showcase.tsx';
import { tapProps } from '../ui/feel.ts';

const a = TUTORIAL.assistant;
const appearance = a.portrait.appearance as unknown as Appearance; // checked against the portrait's lists in the test

/** Her face, small (the guide card, the help): the imported picture's icon, else the generated one. */
export function AssistantPortrait({ club, size }: { club: Pick<ClubRef, 'colors'>; size: number }) {
  const { art } = assistantArt(useAssistantPresets());
  if (art) return <PlayerPicture p={{ portrait: { seed: a.portrait.seed, appearance }, art }} slot="ICON" club={club} size={size} label={a.nameJa} />;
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

/**
 * Her on the stage (T9-08): the imported picture whole (with the expression when she has that
 * variant), else the generated portrait.
 */
export function AssistantStagePicture({ club, expression }: { club: Pick<ClubRef, 'colors'>; expression?: string }) {
  const lib = useArt();
  const { variants } = assistantArt(useAssistantPresets());
  const hash = (expression ? variants.get(expression) : undefined) ?? variants.get('');
  const [failed, setFailed] = useState<string | null>(null);
  if (hash && failed !== hash)
    return <img className="stage-art" src={wholeUrl(lib, hash)} alt={a.nameJa} draggable={false} onError={() => setFailed(hash)} />;
  return (
    <Showcase seed={a.portrait.seed} name={a.nameJa}>
      <Portrait seed={a.portrait.seed} appearance={appearance} club={club} uniform="PRACTICE" size={360} label={a.nameJa} backdrop={false} />
    </Showcase>
  );
}

export function AssistantGuide({
  lines,
  club,
  onDone,
  variant = 'card',
  onFace,
}: {
  lines: readonly string[];
  club: Pick<ClubRef, 'colors'>;
  onDone: () => void;
  variant?: 'card' | 'stage';
  /** On the stage: her expression for the line shown (the last of several smiles, T9-08). */
  onFace?: (face: string | undefined) => void;
}) {
  // On the stage the lines come one by one (as an event's); on a card all at once.
  const [at, setAt] = useState(0);
  const last = variant === 'card' || at >= lines.length - 1;
  const shown = variant === 'card' ? lines : lines.slice(at, at + 1);
  const go = () => (last ? onDone() : setAt(at + 1));
  const face = variant === 'stage' && lines.length > 1 && last ? 'SMILE' : undefined;
  useEffect(() => onFace?.(face), [face, onFace]);
  // Enter/Space reads on (T9-07): on the stage as a dialogue box; over a screen as the screen's own.
  const ref = useRef<HTMLDivElement>(null);
  // On the stage a tap anywhere reads on (T12-17); the last line waits for 「わかった」.
  useTapAnywhere(variant === 'stage' && !last, () => setAt((n) => Math.min(n + 1, lines.length - 1)), at);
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
        // Her lines, read like a conversation (§3.3 rule 5 counts the screen's own words).
        <p key={x} className="guide-line" data-dialogue="">
          {x}
        </p>
      ))}
      <div className="choices">
        <button type="button" className="primary" {...tapProps({ onClick: go }, 'decide')}>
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
