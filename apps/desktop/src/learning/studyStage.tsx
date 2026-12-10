/**
 * The study's stage, shared by ふたりきりの勉強会 (T17-03, ADR-023) and the training (T24-03, ADR-027):
 * her photo whole in its frame (`PHOTO_FIT`) over its blurred copy (`PhotoBackdrop`), the frame
 * above the card (`useCardSpace`), the stand-in picture when there is no photo (`StudyPhoto`), the top
 * row (「やめる」 and 「残り n」), the small glass card of the word and its answers (`StudyCard`), the
 * one screen, and her voices. The CSS is the study's (`.study-*` in screens.css), not a copy.
 * @see docs/06_ui_ux.md §4.15, docs/02_gdd.md §10.13, §10.15
 */
import { useLayoutEffect, type ComponentProps } from 'react';
import { studyCandidates, type PlayerArt, type StudyCandidate } from '@etoile/core';
import { isStudyVoiceScene } from '@etoile/assets';
import type { ClubRef, EventView } from '../ipc/protocol.ts';
import type { ArtLibrary } from '../art/library.ts';
import { StagePicture } from '../stage/Stage.tsx';
import { t } from '../i18n/index.ts';
import { Button } from '../ui/controls.tsx';
import { useOneScreen } from '../ui/PagedFlow.tsx';
import { playVoice } from '../audio/voice.ts';
import { QuestionView } from './Vocabulary.tsx';

/** The gap between her photo's frame and the card under it (T23-07), in px. */
const CARD_GAP = 6;

/**
 * Her photo whole in its frame (T23-08): never cut (contain), at the frame's foot and in the middle
 * across, never zoomed (the slow zoom is the blurred copy's alone).
 * @see docs/06_ui_ux.md §4.15
 */
export const PHOTO_FIT = { objectFit: 'contain', objectPosition: '50% 100%' } as const;

/**
 * The blurred, darkened copy of her photo over the whole screen behind the frame and the card
 * (T23-08): what the photo leaves of its frame, and under the card's word, is her photo, not black.
 * @see docs/06_ui_ux.md §4.15
 */
export function PhotoBackdrop({ url }: { url: string }) {
  return (
    <div className="study-backdrop" aria-hidden="true">
      <img key={url} className="study-photo-blur" src={url} alt="" draggable={false} />
    </div>
  );
}

/**
 * The shade under the foot of her photo's frame on a portrait screen (T24-05): the card's word lies
 * on the photo's foot, so a gradient from about `rgba(0,0,0,0.55)` at the frame's foot fades upward
 * over the word's height and about 40px more (`--study-word-space`, measured by `useCardSpace`). The
 * text keeps its shadow; the answers stay glass.
 * @see docs/06_ui_ux.md §4.15
 */
export function StudyShade() {
  return <div className="study-shade" aria-hidden="true" />;
}

/**
 * The answers' part of a question (T24-05): the 2×2 choices, the sound choices, the written answer
 * (`QuestionView` marks each with this class). Her photo's frame ends just above it.
 */
export const ANSWERS = '.learn-answers';

/**
 * Her photo's frame on a portrait screen (T23-07; T24-05): the session's `--study-card-space` is the
 * height from the top of the answers' part (the white choices, the written answer) to the bottom
 * (and a small gap), so her photo goes down to just above the choices and the word above them lies
 * on its foot; `--study-word-space` is the height of the card's top part (the mode's chip, 「わからない」,
 * the word), for the shade under it (`StudyShade`). It follows the answers' own place (a written
 * answer is taller than four choices); an answered card is not measured, so a right answer or a miss
 * folding the card to its one line keeps the frame where it was (the photo does not jump).
 * T23-08: with no card (the toast, the last photo, the training's clear) the last question's frame
 * stays, so her photo does not move at the end.
 * @see docs/06_ui_ux.md §4.15
 */
export function useCardSpace(
  session: HTMLElement | null,
  glass: HTMLElement | null,
  on: boolean,
): void {
  useLayoutEffect(() => {
    if (!session) return undefined;
    if (!on) {
      session.style.removeProperty('--study-card-space');
      session.style.removeProperty('--study-word-space');
      return undefined;
    }
    if (!glass) return undefined;
    const measure = () => {
      // An answered card is not measured (T23-09): a right answer drops the 「わからない」 row and a miss
      // folds to one line, so her photo keeps the question's frame until the next card.
      if (glass.querySelector('.learn-question.answered')) return;
      const card = glass.getBoundingClientRect().top;
      const answers = glass.querySelector(ANSWERS)?.getBoundingClientRect().top ?? card;
      const space = Math.round(session.getBoundingClientRect().bottom - answers + CARD_GAP);
      if (space <= CARD_GAP) return;
      session.style.setProperty('--study-card-space', `${space}px`);
      session.style.setProperty('--study-word-space', `${Math.max(0, Math.round(answers - card))}px`);
    };
    measure();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    ro?.observe(glass);
    ro?.observe(session);
    return () => ro?.disconnect();
  }, [session, glass, on]);
}

/** The section is one screen while this is shown (no pages). */
export function StudyOneScreen() {
  useOneScreen();
  return null;
}

/**
 * Her voice for a scene's line (T17-06, docs/12 §10.4): only the study's slots (the training uses
 * them too, T24-03).
 * @see docs/12 §10.4
 */
export function playStudyVoice(lib: ArtLibrary, character: string, scene: string): boolean {
  return isStudyVoiceScene(scene) && playVoice(lib, character, scene);
}

/**
 * Her photos as candidates (her study photos, her training photos and clear images, and her scene
 * photos counted in their places' tiers).
 * @see docs/11 §13, §14
 */
export async function photoCandidates(lib: ArtLibrary, key: string): Promise<StudyCandidate[]> {
  const [study, scenes] = await Promise.all([
    lib.studyPhotos().catch(() => []),
    lib.scenes().catch(() => []),
  ]);
  return studyCandidates(
    study.filter((p) => p.contentKey === key),
    scenes.filter((p) => p.contentKey === key),
  );
}

/** The photo on screen: one of her photos, or her costume or base picture in its place. */
export interface Shown {
  readonly kind: 'PHOTO' | 'COSTUME' | 'BASE';
  readonly hash?: string;
  readonly url?: string;
  /** Not seen before (the last photo's NEW). */
  readonly fresh?: boolean;
}

/** Who is in the photo: her name (the photo's words) and her pictures (the stand-ins). */
export interface StudyHer {
  readonly name: string;
  readonly who: EventView['cast'][string];
  /** Her casual (or chosen) outfit's picture, apart from the base picture. */
  readonly costume?: PlayerArt | undefined;
}

/**
 * The photo in its frame (T23-08): her photo whole, or her costume or base picture standing in.
 * @see docs/06_ui_ux.md §4.15
 */
export function StudyPhoto({
  shown,
  her,
  club,
}: {
  shown: Shown;
  her: StudyHer;
  club: Pick<ClubRef, 'colors'>;
}) {
  if (shown.kind === 'PHOTO' && shown.url)
    return (
      <img
        key={shown.hash}
        className="study-photo"
        src={shown.url}
        alt={t('study.photoAlt', { name: her.name })}
        draggable={false}
        style={PHOTO_FIT}
      />
    );
  return (
    <div key={shown.kind} className="study-photo study-photo-art">
      <StagePicture
        who={{
          ...her.who,
          ...(shown.kind === 'COSTUME' && her.costume ? { art: her.costume } : {}),
        }}
        club={club}
      />
    </div>
  );
}

/**
 * The top row over the photo (T17-03): 「やめる」 and the cards left.
 * @see docs/06_ui_ux.md §4.15
 */
export function StudyTop({ left, onQuit }: { left: number; onQuit: () => void }) {
  return (
    <div className="study-top">
      <Button className="study-quit" onClick={onQuit}>
        {t('learn.quitShort')}
      </Button>
      <span className="study-left">{t('study.left', { n: left })}</span>
    </div>
  );
}

/**
 * The small card at the bottom (T17-09, T23-08): the word clear on her blurred photo, the answers'
 * parts glass; a right answer goes on by itself, a miss is one line. `glassRef` is the card's box
 * (`useCardSpace` measures it).
 * @see docs/06_ui_ux.md §4.15
 */
export function StudyCard({
  glassRef,
  ...q
}: { glassRef: (el: HTMLDivElement | null) => void } & Omit<
  ComponentProps<typeof QuestionView>,
  'bare' | 'compact' | 'time' | 'autoNext' | 'onPaused'
>) {
  return (
    <div ref={glassRef} className="study-glass">
      <QuestionView
        bare
        compact
        time={undefined}
        autoNext={false}
        onPaused={() => undefined}
        {...q}
      />
    </div>
  );
}
