/**
 * Her lines in the study session (ADR-023, docs/02 §10.13, T17-04): the stage from her affinity,
 * dating and the settings (BOND and LOVER only at fan service 2 or more, else CLOSE at most;
 * LOVER only when dating at romance 2), the cell of her personality — the romance-0 version at
 * romance 0 — with her own lines first, and one line of a scene by a key (the display's own stream).
 * @see docs/02_gdd.md §10.13
 */
import { hash64 } from '@etoile/engine';
import { STUDY_SCENES, type StudyLines, type StudyScene, type StudyStage } from '@etoile/content';

/** Her stage in the study lines. */
export function studyStage(a: { readonly level: number; readonly dating: boolean; readonly romance: number; readonly fanService: number }, s: Pick<StudyLines, 'stages'>): StudyStage {
  const st: StudyStage = a.dating && a.romance >= 2 ? 'LOVER' : a.level >= s.stages.BOND ? 'BOND' : a.level >= s.stages.CLOSE ? 'CLOSE' : 'FRIEND';
  return a.fanService < 2 && (st === 'BOND' || st === 'LOVER') ? 'CLOSE' : st;
}

/**
 * Her lines for every scene (her own before the template's; the romance-0 version at romance 0).
 * @see docs/02 §10.13
 */
export function studyLinesFor(
  s: StudyLines,
  a: { readonly key: string; readonly personality: string; readonly level: number; readonly dating: boolean; readonly romance: number; readonly fanService: number },
): Record<StudyScene, readonly string[]> {
  const stage = studyStage(a, s);
  const byP = s.personality[a.personality as keyof StudyLines['personality']] ?? s.personality.LEADER;
  const cell = byP[stage];
  const plain = a.romance === 0;
  const base = plain && cell.romance0 && cell.romance0 !== 'SAME' ? cell.romance0 : cell.lines;
  const own = s.byCharacter[a.key]?.[stage];
  const mine = plain ? own?.romance0 : own?.lines;
  return Object.fromEntries(STUDY_SCENES.map((sc) => [sc, mine?.[sc]?.length ? mine[sc] : base[sc]])) as unknown as Record<StudyScene, readonly string[]>;
}

/** One line of a scene by a key, its slots filled ({A}, {answer}, {reviews}); undefined with none. */
export function studyLine(lines: Partial<Record<StudyScene, readonly string[]>>, scene: StudyScene, key: string, vars: { readonly A?: string; readonly answer?: string; readonly reviews?: number }): string | undefined {
  const ls = lines[scene];
  if (!ls?.length) return undefined;
  const t = ls[Number(hash64('study-line', key, scene) % BigInt(ls.length))]!;
  return t.replace(/\{(A|answer|reviews)\}/g, (_, k: 'A' | 'answer' | 'reviews') => String(vars[k] ?? ''));
}
