/**
 * Her stage from her affinity, dating and the settings (ADR-023, docs/02 §10.13, T17-04): BOND and
 * LOVER only at fan service 2 or more, else CLOSE at most; LOVER only when dating at romance 2. The
 * home's line (T18-03) and the night before a match (T20-01) use it. The study session's own lines
 * left the screen in T17-09 (its voices only), so the lines' picking is gone from here.
 * @see docs/02_gdd.md §10.13
 */
import type { StudyLines, StudyStage } from '@etoile/content';

/** Her stage in the study lines. */
export function studyStage(a: { readonly level: number; readonly dating: boolean; readonly romance: number; readonly fanService: number }, s: Pick<StudyLines, 'stages'>): StudyStage {
  const st: StudyStage = a.dating && a.romance >= 2 ? 'LOVER' : a.level >= s.stages.BOND ? 'BOND' : a.level >= s.stages.CLOSE ? 'CLOSE' : 'FRIEND';
  return a.fanService < 2 && (st === 'BOND' || st === 'LOVER') ? 'CLOSE' : st;
}
