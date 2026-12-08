/**
 * The synthesized sound effects (ADR-016, T12-02, docs/12 §7): while there is no sound file, each
 * effect is a few short tones made with Web Audio — no file, no network. A file (a jingle in the
 * assets' manifest under the same event) comes first; these only fill in.
 * @see docs/12_assets.md §7
 * @see docs/adr/ADR-016-phase12-training-and-rewards.md
 */

/** The effects (the names the screens ask for). */
export const SE_NAMES = [
  'tap',
  'decide',
  'cancel',
  'up',
  'correct',
  'wrong',
  'point',
  'ticket',
  'flip',
  'rankup',
  'sack',
  'intercept',
  'cutin',
  'touchdown',
  'win',
  'toast',
] as const;
export type SeName = (typeof SE_NAMES)[number];

/** One tone: a wave from `freq` (to `to`, sliding), starting at `at` (s), lasting `dur` (s). */
export interface Tone {
  readonly wave: OscillatorType | 'noise';
  readonly freq: number;
  readonly to?: number;
  readonly at: number;
  readonly dur: number;
  /** Its loudness (0–1, before the effects' volume). */
  readonly gain: number;
}

const note = (wave: OscillatorType, freq: number, at: number, dur: number, gain = 0.22, to?: number): Tone => ({
  wave,
  freq,
  at,
  dur,
  gain,
  ...(to !== undefined ? { to } : {}),
});

// The notes (Hz).
const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const C6 = 1046.5;
const E6 = 1318.5;
const G4 = 392;
const A4 = 440;
const D5 = 587.33;
const B5 = 987.77;

/** Each effect's tones. */
export const SE_RECIPES: Readonly<Record<SeName, readonly Tone[]>> = {
  // A light tick.
  tap: [note('triangle', 1400, 0, 0.05, 0.18)],
  // Two notes up: yes.
  decide: [note('square', E5, 0, 0.07, 0.12), note('square', B5, 0.06, 0.1, 0.12)],
  // Two notes down: back.
  cancel: [note('triangle', A4, 0, 0.07, 0.2), note('triangle', G4 * 0.9, 0.06, 0.1, 0.2)],
  // A quick rising sweep and a sparkle: UP!
  up: [note('square', C5, 0, 0.12, 0.1, C6), note('sine', E6, 0.1, 0.16, 0.18)],
  // Bright third: right.
  correct: [note('sine', E5, 0, 0.1, 0.24), note('sine', C6, 0.08, 0.18, 0.24)],
  // A low buzz falling: wrong.
  wrong: [note('sawtooth', 220, 0, 0.18, 0.12, 160)],
  // A coin: two quick high notes.
  point: [note('square', B5, 0, 0.06, 0.1), note('square', E6, 0.06, 0.16, 0.1)],
  // A ticket: a rising arpeggio with a shimmer.
  ticket: [
    note('triangle', C5, 0, 0.09, 0.2),
    note('triangle', E5, 0.08, 0.09, 0.2),
    note('triangle', G5, 0.16, 0.09, 0.2),
    note('sine', C6, 0.24, 0.3, 0.22),
    note('sine', E6, 0.3, 0.3, 0.1),
  ],
  // A card turned: a soft swish.
  flip: [{ wave: 'noise', freq: 2400, to: 900, at: 0, dur: 0.14, gain: 0.16 }],
  // A rank up: a fanfare of four.
  rankup: [
    note('square', G4, 0, 0.1, 0.12),
    note('square', C5, 0.1, 0.1, 0.12),
    note('square', E5, 0.2, 0.1, 0.12),
    note('square', G5, 0.3, 0.4, 0.14),
    note('sine', C6, 0.3, 0.45, 0.12),
  ],
  // A sack: a thump.
  sack: [note('sine', 140, 0, 0.18, 0.4, 50), { wave: 'noise', freq: 600, to: 200, at: 0, dur: 0.1, gain: 0.18 }],
  // An interception: a swish that turns back up.
  intercept: [{ wave: 'noise', freq: 3000, to: 700, at: 0, dur: 0.16, gain: 0.14 }, note('triangle', 330, 0.12, 0.22, 0.16, 660)],
  // An ability's cut-in: a bright shing.
  cutin: [{ wave: 'noise', freq: 5000, to: 2500, at: 0, dur: 0.08, gain: 0.1 }, note('sine', 1320, 0.02, 0.3, 0.1, 1760)],
  // A touchdown: a short fanfare.
  touchdown: [
    note('square', C5, 0, 0.12, 0.12),
    note('square', C5, 0.13, 0.08, 0.12),
    note('square', G5, 0.22, 0.12, 0.12),
    note('square', C6, 0.36, 0.5, 0.14),
    note('triangle', E5, 0.36, 0.5, 0.12),
  ],
  // A win: a longer fanfare that resolves.
  win: [
    note('square', G4, 0, 0.12, 0.12),
    note('square', C5, 0.12, 0.12, 0.12),
    note('square', E5, 0.24, 0.12, 0.12),
    note('square', G5, 0.36, 0.22, 0.12),
    note('square', E5, 0.6, 0.12, 0.12),
    note('square', G5, 0.72, 0.7, 0.14),
    note('triangle', C6, 0.72, 0.7, 0.12),
    note('triangle', D5, 0.72, 0.7, 0.06),
  ],
  // The study's toast (T17-05): two glasses clink — two high bright pings and a shimmer that rings on.
  toast: [
    { wave: 'noise', freq: 7000, to: 4000, at: 0, dur: 0.03, gain: 0.12 },
    note('sine', 2637, 0, 0.6, 0.18),
    note('sine', 3951, 0.005, 0.5, 0.1),
    note('sine', 2793, 0.09, 0.7, 0.14),
    note('sine', 5274, 0.1, 0.35, 0.05),
  ],
};

/** The effect a scene's jingle stands for (`content/assets/vocabulary.json`), when it has no file. */
export const JINGLE_SE: Readonly<Partial<Record<string, SeName>>> = {
  touchdown: 'touchdown',
  win: 'win',
  champion: 'win',
  answer_correct: 'correct',
  answer_wrong: 'wrong',
  points_spend: 'point',
  growth_up: 'up',
  level_up: 'rankup',
  session_complete: 'point',
  toast: 'toast',
  topic_gain: 'ticket',
  streak: 'up',
  goal_complete: 'win',
  chapter: 'win',
  playoff_berth: 'win',
  ability: 'rankup',
  memorial: 'rankup',
};

/** The jingle an effect gives way to when that jingle has a file. */
export const SE_JINGLE: Readonly<Partial<Record<SeName, string>>> = {
  touchdown: 'touchdown',
  win: 'win',
  correct: 'answer_correct',
  wrong: 'answer_wrong',
  point: 'points_spend',
  up: 'growth_up',
  rankup: 'level_up',
  toast: 'toast',
};

/** Whether a name is one of the effects. */
export const isSeName = (name: string): name is SeName => (SE_NAMES as readonly string[]).includes(name);

/** The effect's length (s), for tests and for not stacking the same sound. */
export const seLength = (name: SeName): number => Math.max(...SE_RECIPES[name].map((t) => t.at + t.dur));
