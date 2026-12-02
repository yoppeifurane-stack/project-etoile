/**
 * Who is on the field: the first player on each slot's depth chart who is not already playing.
 * Minimal version (starters only); substitutions for fatigue and injuries are T1-20.
 * @see docs/03_football_engine.md §5.1 step 3
 */
import type { Formation, Front, Personnel } from '@etoile/content';
import { SLOT_POSITION, type PlayerSnapshot, type Slot, type TeamSnapshot } from './types.ts';

/** The players on the field by slot. */
export type Lineup = Readonly<Partial<Record<Slot, PlayerSnapshot>>>;

const SLOT_ORDER = Object.keys(SLOT_POSITION) as Slot[];

/** The offensive slots of a formation's personnel variant, in slot order. */
export function offenseSlots(formation: Formation, personnel: Personnel): Slot[] {
  const variant = formation.variants[personnel];
  if (!variant) throw new Error(`formation ${formation.id} has no ${personnel} personnel`);
  return SLOT_ORDER.filter((s) => s in variant);
}

/** The defensive slots of a front, in the front's order (left to right for the line). */
export function defenseSlots(front: Front): Slot[] {
  return front.slots.map((s) => s.slot);
}

/**
 * Fills `slots` in order from the depth chart, never using a player twice.
 * Throws when a slot cannot be filled.
 */
const BY_ID = new WeakMap<TeamSnapshot, ReadonlyMap<string, PlayerSnapshot>>();

export function lineup(team: TeamSnapshot, slots: readonly Slot[]): Lineup {
  let byId = BY_ID.get(team);
  if (!byId) BY_ID.set(team, (byId = new Map(team.players.map((p) => [p.id, p]))));
  const used = new Set<string>();
  const out: Partial<Record<Slot, PlayerSnapshot>> = {};
  for (const slot of slots) {
    const id = (team.depth[slot] ?? []).find((pid) => !used.has(pid) && byId.has(pid));
    if (id === undefined) throw new Error(`${team.id}: nobody available for ${slot}`);
    used.add(id);
    out[slot] = byId.get(id)!;
  }
  return out;
}
