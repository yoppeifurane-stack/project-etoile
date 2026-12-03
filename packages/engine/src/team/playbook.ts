/**
 * The team's playbook as the coaches read it (docs/06 §4.5, T3-07): a play turned off is never
 * called; a listed play's weight replaces the content's base weight. Without a playbook every
 * play keeps its base weight, so the results are those of the content alone.
 * @see docs/06_ui_ux.md §4.5, docs/03_football_engine.md §11.2–11.3
 */
import type { TeamSnapshot } from './types.ts';

type Side = 'offense' | 'defense';

/** Whether the team may call the play. */
export function inPlaybook(team: TeamSnapshot, side: Side, id: string): boolean {
  return team.playbook?.[side]?.[id]?.enabled ?? true;
}

/** The play's weight for the team: the playbook's, else the content's base weight. */
export function playbookWeight(
  team: TeamSnapshot,
  side: Side,
  play: { readonly id: string; readonly baseWeight: number },
): number {
  return team.playbook?.[side]?.[play.id]?.weight ?? play.baseWeight;
}

/**
 * The plays the team may call among `plays`; if the playbook leaves none (every play of the
 * situation turned off), all of them, so a call is always possible.
 */
export function playbookFilter<T extends { readonly id: string }>(
  team: TeamSnapshot,
  side: Side,
  plays: readonly T[],
): T[] {
  const kept = plays.filter((p) => inPlaybook(team, side, p.id));
  return kept.length > 0 ? kept : [...plays];
}
