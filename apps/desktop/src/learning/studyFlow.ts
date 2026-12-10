/**
 * The study session's flow (ADR-023, docs/02 §10.13, T17-03): the three acts by thirds of the
 * day's cards (tiers 1, 2 and 3, capped by the setting), a new photo every 3 right answers, the act's
 * change on the next right answer, the run of right answers (the lines of 5 and 10 in a row). Pure.
 * @see docs/02_gdd.md §10.13, docs/06_ui_ux.md §4.15
 */

export type Act = 1 | 2 | 3;

/** Right answers between two photos. */
export const RIGHTS_PER_PHOTO = 3;

/** The act of the answer given after `answered` answers, of `total` cards (thirds; the rest in act 3). */
export function actOf(answered: number, total: number): Act {
  const n = Math.max(1, total);
  if (answered < Math.ceil(n / 3)) return 1;
  if (answered < Math.ceil((2 * n) / 3)) return 2;
  return 3;
}

export interface StudyFlow {
  /** The act whose tier is on screen. */
  readonly act: Act;
  /** Right answers since the last photo. */
  readonly rights: number;
  /** Right answers in a row. */
  readonly streak: number;
  /** The photo's switch number (0 the first). */
  readonly switchNo: number;
  readonly answered: number;
}

export const FLOW_START: StudyFlow = { act: 1, rights: 0, streak: 0, switchNo: 0, answered: 0 };

/** What an answer brings about. */
export interface FlowStep {
  readonly flow: StudyFlow;
  /** A new photo: of the same tier (`PHOTO`) or of the next act's (`ACT`); a wrong answer never switches. */
  readonly change: 'NONE' | 'PHOTO' | 'ACT';
  /** The run reached 5 or 10 just now. */
  readonly streak: 0 | 5 | 10;
  /** The act's line (act2, act3) to say. */
  readonly actLine: 0 | 2 | 3;
}

/**
 * After an answer (docs/02 §10.13): 3 right answers bring the next photo; once the answers reach
 * the next third, the next right answer brings the next act's tier. A wrong answer changes nothing
 * on screen (the run starts again).
 */
export function afterStudyAnswer(f: StudyFlow, right: boolean, total: number): FlowStep {
  const answered = f.answered + 1;
  if (!right) return { flow: { ...f, answered, streak: 0 }, change: 'NONE', streak: 0, actLine: 0 };
  const streak = f.streak + 1;
  const due = actOf(answered - 1, total);
  if (due > f.act) {
    return {
      flow: { act: due, rights: 0, streak, switchNo: f.switchNo + 1, answered },
      change: 'ACT',
      streak: streak === 5 || streak === 10 ? streak : 0,
      actLine: due === 2 ? 2 : 3,
    };
  }
  const rights = f.rights + 1;
  const photo = rights >= RIGHTS_PER_PHOTO;
  return {
    flow: {
      ...f,
      answered,
      streak,
      rights: photo ? 0 : rights,
      switchNo: photo ? f.switchNo + 1 : f.switchNo,
    },
    change: photo ? 'PHOTO' : 'NONE',
    streak: streak === 5 || streak === 10 ? streak : 0,
    actLine: 0,
  };
}

/** The training's flow (ADR-027, docs/02 §10.15, T24-03): one tier, no acts. */
export interface TrainingFlow {
  /** Right answers since the last photo. */
  readonly rights: number;
  /** Right answers in a row. */
  readonly streak: number;
  /** The photo's switch number (0 the first). */
  readonly switchNo: number;
}

export const TRAINING_START: TrainingFlow = { rights: 0, streak: 0, switchNo: 0 };

/**
 * After an answer in the training (docs/02 §10.15): every `every` right answers bring her next photo
 * (`content/ui/feel.json` training.photoEvery); a wrong answer changes nothing on screen (the run
 * starts again, the rights toward the next photo stay).
 * @see docs/02_gdd.md §10.15
 */
export function afterTrainingAnswer(
  f: TrainingFlow,
  right: boolean,
  every: number,
): { readonly flow: TrainingFlow; readonly change: boolean; readonly streak: 0 | 5 | 10 } {
  if (!right) return { flow: { ...f, streak: 0 }, change: false, streak: 0 };
  const streak = f.streak + 1;
  const rights = f.rights + 1;
  const change = rights >= Math.max(1, every);
  return {
    flow: { rights: change ? 0 : rights, streak, switchNo: change ? f.switchNo + 1 : f.switchNo },
    change,
    streak: streak === 5 || streak === 10 ? streak : 0,
  };
}
