/**
 * The feel of a moment (ADR-024, docs/06 §3.3, T18-01): its sound and its haptic, as
 * `content/ui/feel.json` says. Always within the settings: the mute and the volumes (the audio's
 * buses), 「タップの音」 (the buttons' tap only) and 「振動」 (`haptics.ts`, nothing on the desktop or
 * in a browser). The tier is the screens' to show (`Ceremony`, `CountUp`), read from the same file.
 * @see docs/06_ui_ux.md §3.3
 */
import feelJson from '../../../../content/ui/feel.json';
import type { Feel, FeelEvent, FeelTier } from '@etoile/content';
import { isSeName } from '../audio/synth.ts';
import { loadVolumes } from '../audio/settings.ts';
import { haptic } from '../haptics.ts';
import { playJingleEvent, playSe } from '../stage/audio.ts';

const FEEL = feelJson as Feel;

/** The tier of a moment. @see docs/06 §3.3 */
export const feelTier = (event: FeelEvent): FeelTier => FEEL.events[event].tier;

/** How long a tier's count-up runs (ms). @see docs/06 §3.3 */
export const countUpMs = (tier: FeelTier): number => FEEL.countUpMs[tier];
/** How long a main character's cut-in stays (T20-04, `feel.json` cutInMs). @see docs/02 §17.4 */
export const cutInMs = (): number => FEEL.cutInMs;
/** The training's photo pace and crossfade (T24-03, `feel.json` training). @see docs/02 §10.15 */
export const trainingFeel = (): Feel['training'] => FEEL.training;

/** What a moment did (tests and the screen rules). */
export interface FeelOut {
  readonly event: FeelEvent;
  readonly sound: string | null;
  readonly haptic: string | null;
}

let felt: FeelOut[] = [];
/** The moments felt since the last reset (tests). */
export const feltLog = (): readonly FeelOut[] => felt;
export const resetFelt = (): void => {
  felt = [];
};

/**
 * The sound and the haptic of a moment. The tap's sound only while 「タップの音」 is on; no sound at
 * all while muted (the haptic stays: it has its own setting). `sound` overrides the file's sound
 * (a button that names its own effect, `data-se`); `null` leaves the sound to the caller (a scene's
 * cue that plays the same jingle), so it never sounds twice.
 * @see docs/06 §3.3
 */
export function feel(event: FeelEvent, sound?: string | null): FeelOut {
  const e = FEEL.events[event];
  const v = loadVolumes();
  const tapOff = (event === 'tap' || event === 'decide') && !v.tap;
  const name = v.muted || tapOff || sound === null ? null : (sound ?? e.sound);
  if (name) {
    if (isSeName(name)) playSe(name);
    else playJingleEvent(name);
  }
  if (e.haptic) haptic(e.haptic);
  const out = { event, sound: name, haptic: e.haptic };
  felt = [...felt, out];
  return out;
}

type TapProps<E> = {
  readonly onPointerDown?: ((e: E) => void) | undefined;
  readonly onClick?: ((e: E) => void) | undefined;
  readonly disabled?: boolean | undefined;
};

/**
 * The tap of a shared control (docs/06 §3.3 rule 3): felt the moment it is pressed (pointerdown),
 * once — a key's click (detail 0) is felt on the click instead. A control that is off is never felt.
 * The main and gold buttons feel 「decide」. `data-feel` tells the global tap (audio/index.ts) to stay out.
 * @see docs/06 §3.3
 */
export function tapProps<E extends { detail: number; currentTarget: EventTarget }>(
  p: TapProps<E>,
  event: 'tap' | 'decide' = 'tap',
  se?: string,
) {
  return {
    'data-feel': event,
    onPointerDown: (e: E) => {
      if (!p.disabled) feel(event, se);
      p.onPointerDown?.(e);
    },
    onClick: (e: E) => {
      if (!p.disabled && e.detail === 0) feel(event, se);
      p.onClick?.(e);
    },
  };
}
