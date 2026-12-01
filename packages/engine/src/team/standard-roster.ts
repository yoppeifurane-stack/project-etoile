/**
 * The standard roster: test and development data, not player generation (that is T2-11; the
 * league's simple roster generator is T1-26). Every attribute 70, normal condition, 100 at the
 * own position, a backup at every position and a depth chart for every slot.
 * @see docs/09_roadmap.md T1-04
 */
import { flatAttrs } from './attrs.ts';
import type { PlayerId, PlayerSnapshot, Position, Slot, TeamSnapshot } from './types.ts';

/** Players per position (45). */
const SQUAD: readonly (readonly [Position, number])[] = [
  ['QB', 2], ['RB', 2], ['FB', 1], ['WR', 5], ['TE', 3], ['OT', 3], ['OG', 3], ['C', 2],
  ['DE', 4], ['DT', 3], ['OLB', 3], ['ILB', 3], ['CB', 5], ['S', 4], ['K', 1], ['P', 1],
]; // prettier-ignore

/** Depth chart by position code and number, e.g. `WR4` → `<team>-WR4`. */
const DEPTH: Readonly<Record<Slot, readonly string[]>> = {
  QB: ['QB1', 'QB2'], RB: ['RB1', 'RB2'], FB: ['FB1', 'RB2'],
  X: ['WR1', 'WR4'], Z: ['WR2', 'WR5'], SL: ['WR3', 'WR4'], SR: ['WR4', 'WR5'], S3: ['WR5', 'WR4'],
  Y: ['TE1', 'TE3'], Y2: ['TE2', 'TE3'], Y3: ['TE3', 'TE2'],
  LT: ['OT1', 'OT3'], RT: ['OT2', 'OT3'], LG: ['OG1', 'OG3'], RG: ['OG2', 'OG3'], C: ['C1', 'C2'],
  DE_L: ['DE1', 'DE3'], DE_R: ['DE2', 'DE4'], DT_L: ['DT1', 'DT3'], DT_R: ['DT2', 'DT3'],
  NT: ['DT3', 'DT1'], DL_L: ['DT3', 'DE3'], DL_R: ['DT1', 'DE4'],
  OLB_L: ['OLB1', 'OLB3'], OLB_R: ['OLB2', 'OLB3'],
  ILB_L: ['ILB1', 'ILB3'], ILB_R: ['ILB2', 'ILB3'], MLB: ['ILB1', 'ILB3'],
  CB1: ['CB1', 'CB5'], CB2: ['CB2', 'CB5'], CB3: ['CB3', 'CB5'], CB4: ['CB4', 'CB5'],
  FS: ['S1', 'S3'], SS: ['S2', 'S4'],
  K: ['K1', 'P1'], P: ['P1', 'K1'], KR: ['WR4', 'RB2'], PR: ['WR5', 'CB5'],
}; // prettier-ignore

/**
 * A standard team whose player ids are `<teamId>-<POS><n>` (e.g. `HOME-QB1`).
 * @see docs/09_roadmap.md T1-04
 */
export function standardTeam(teamId: string): TeamSnapshot {
  const id = (code: string): PlayerId => `${teamId}-${code}`;
  const players: PlayerSnapshot[] = SQUAD.flatMap(([position, count]) =>
    Array.from({ length: count }, (_, i) => ({
      id: id(`${position}${i + 1}`),
      position,
      attrs: flatAttrs(70),
      condition: 'NORMAL' as const,
      fit: { [position]: 100 },
      abilities: [],
    })),
  );
  const depth = Object.fromEntries(
    Object.entries(DEPTH).map(([slot, codes]) => [slot, codes.map(id)]),
  ) as Record<Slot, PlayerId[]>;
  return { id: teamId, players, depth };
}
