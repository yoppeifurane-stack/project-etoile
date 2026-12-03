/**
 * The defensive game plan's player assignments, applied to the coach's call at the snap
 * (docs/02 §9.4, docs/03 §11.3; T3-08a):
 * - CB shadow: in man coverage, CB1 takes the named opponent receiver wherever he lines up
 *   (the others are matched as usual to who is left).
 * - QB spy: in man coverage, the named defender, if on the field in a MAN or robber assignment,
 *   spies the quarterback instead (his receiver goes to the leftover matching; docs/03 §6.5.2 allows
 *   a spy only over man coverage). The spy's effect is the existing one (scramble lane, §6.7).
 * Nothing changes without a shadow or a spy, or in zone coverage: the same call object comes back.
 * @see docs/03_football_engine.md §11.3, §6.4, §6.5.2
 */
import type { ContentPack, DefCall, OffPlay } from '@etoile/content';
import { defenseSlots, lineup, offenseSlots } from '../team/lineup.ts';
import { DEFAULT_DEFENSE_PLAN, type TeamSnapshot } from '../team/types.ts';

export function applyDefensePlan(input: {
  readonly call: DefCall;
  readonly offense: TeamSnapshot;
  readonly defense: TeamSnapshot;
  readonly play: OffPlay;
  readonly content: ContentPack;
}): DefCall {
  const { call, offense, defense, play, content } = input;
  const plan = defense.defensePlan ?? DEFAULT_DEFENSE_PLAN;
  if (plan.cbShadow === undefined && plan.qbSpy === undefined) return call;
  const coverage = content.coverages.find((c) => c.id === call.coverage);
  if (coverage?.under !== 'MAN') return call;
  let assignments = call.assignments;

  if (plan.cbShadow !== undefined && assignments.CB1?.role === 'MAN') {
    const formation = content.formations.find((f) => f.id === play.formation);
    const offLine = formation ? lineup(offense, offenseSlots(formation, play.personnel)) : {};
    const slot = Object.keys(play.routes ?? {})
      .sort()
      .find((s) => offLine[s as keyof typeof offLine]?.id === plan.cbShadow);
    if (slot)
      assignments = {
        ...assignments,
        CB1: {
          ...assignments.CB1,
          manTarget: { ...assignments.CB1.manTarget!, receiver: slot as never },
        },
      };
  }

  if (plan.qbSpy !== undefined) {
    const front = content.fronts.find((f) => f.id === call.front);
    const defLine = front ? lineup(defense, defenseSlots(front)) : {};
    const slot = Object.keys(assignments)
      .sort()
      .find((s) => defLine[s as keyof typeof defLine]?.id === plan.qbSpy);
    const a = slot ? assignments[slot as keyof typeof assignments] : undefined;
    if (slot && a && (a.role === 'MAN' || a.role === 'ROB'))
      assignments = { ...assignments, [slot]: { role: 'SPY' } };
  }

  return assignments === call.assignments ? call : { ...call, assignments };
}
