/**
 * The intimate spots (ADR-018, docs/02 §11.13): which spots are open (the recovery facility's
 * level, the save's fan-service setting), who is there today and who invites the GM (her affinity
 * level, her personality, the spot's lowest level, the week's limit), and the calendar week. Pure;
 * the draws on their own stream (`hash64(seed, 'venue', …)`), never the match's.
 * @see docs/02_gdd.md §11.13
 */
import { hash64 } from '@etoile/engine';
import type { Venue, VenuePlace, Venues } from '@etoile/content';
import { addDays, weekday } from '../week/days.ts';

export interface VenueCandidate {
  readonly playerId: string;
  readonly personality: string;
  /** Affinity level with the GM (1–5). */
  readonly level: number;
  /** Visits with the GM this calendar week. */
  readonly visitsThisWeek: number;
}

export interface VenueState {
  readonly venue: Venue;
  /** Why it is closed: the facility's level, or the save's fan-service setting. */
  readonly locked?: 'FACILITY' | 'FAN_SERVICE';
  /** The mains there today (in the order given). */
  readonly present: readonly string[];
  /** Those of them who invite the GM. */
  readonly inviters: readonly string[];
}

const unit = (seed: bigint, ...parts: readonly (string | number)[]) => Number(hash64(seed, 'venue', ...parts) % 1000000n) / 1000000;

/** The Monday of a date's calendar week (docs/02 §11.13: the week's limit). */
export function mondayOf(iso: string): string {
  return addDays(iso, -weekday(iso));
}

/** Why a spot is closed, if it is. @see docs/02 §11.13 */
export function venueLock(venue: Venue, o: { readonly facilityLevel: number; readonly fanService: number }): VenueState['locked'] {
  if (venue.tier > o.fanService) return 'FAN_SERVICE';
  if (venue.facilityLevel !== undefined && venue.facilityLevel > o.facilityLevel) return 'FACILITY';
  return undefined;
}

/** The chance she invites the GM, once there (0 below the spot's lowest level). @see docs/02 §11.13 */
export function inviteChance(venue: Venue, c: VenueCandidate, venues: Venues): number {
  const r = venues.rules;
  if (c.level < venue.minLevel || c.visitsThisWeek >= r.perWeek) return 0;
  const p = r.inviteBase + (c.level - 1) * r.invitePerLevel + (r.personality[c.personality as keyof typeof r.personality] ?? 0);
  return Math.min(1, Math.max(0, p));
}

/**
 * The spots of a place today: open or locked, who is there and who invites the GM. A main is at
 * one spot at most a slot (the first one she is drawn at, in the content's order).
 * @see docs/02 §11.13
 */
export function venueStates(
  o: {
    readonly seed: bigint;
    readonly date: string;
    readonly slot: string;
    readonly place: VenuePlace;
    readonly facilityLevel: number;
    readonly fanService: number;
    readonly candidates: readonly VenueCandidate[];
  },
  venues: Venues,
): VenueState[] {
  const taken = new Set<string>();
  return venues.venues
    .filter((v) => v.place === o.place)
    .map((venue) => {
      const locked = venueLock(venue, o);
      if (locked) return { venue, locked, present: [], inviters: [] };
      const present: string[] = [];
      const inviters: string[] = [];
      for (const c of o.candidates) {
        if (taken.has(c.playerId)) continue;
        if (unit(o.seed, 'here', o.date, o.slot, venue.id, c.playerId) >= venues.rules.presence) continue;
        taken.add(c.playerId);
        present.push(c.playerId);
        // Her mood of the day: she may not ask even when she could.
        if (unit(o.seed, 'ask', o.date, o.slot, venue.id, c.playerId) < inviteChance(venue, c, venues)) inviters.push(c.playerId);
      }
      return { venue, present, inviters };
    });
}
