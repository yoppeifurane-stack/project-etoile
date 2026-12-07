/**
 * The intimate spots (ADR-018, docs/02 §11.13, Phase 13): the six places, the club's recovery
 * facility and the numbers of the invitations and their effects. Looks and affinity only: nothing
 * here touches the team's strength.
 * @see docs/02_gdd.md §11.13
 */
import { z } from 'zod';
import { PERSONALITIES } from './generation.ts';

export const VENUE_IDS = ['sauna', 'pool', 'jacuzzi', 'massage', 'nightpool', 'spa'] as const;
export type VenueId = (typeof VENUE_IDS)[number];
export const VENUE_PLACES = ['FACILITY', 'OUTSIDE'] as const;
export type VenuePlace = (typeof VENUE_PLACES)[number];

export const VenueSchema = z.strictObject({
  id: z.enum(VENUE_IDS),
  nameJa: z.string().min(1),
  place: z.enum(VENUE_PLACES),
  /** The recovery facility's level that opens it (FACILITY only). */
  facilityLevel: z.number().int().min(1).max(4).optional(),
  /** The fan-service level of its scenes and photos (docs/02 §14.1). */
  tier: z.number().int().min(2).max(3),
  /** The lowest affinity level of a main who invites the GM there. */
  minLevel: z.number().int().min(1).max(5),
  /** The stage's location id (its backdrop). */
  location: z.string().min(1),
  /** The date spot (content/dates.json) it takes over (ADR-018: the night pool). */
  spot: z.string().optional(),
  /** The narration of a plain visit (`{A}` = her name). */
  visitJa: z.string().min(1),
});
export type Venue = z.infer<typeof VenueSchema>;

const share = z.number().min(0).max(1);
export const VenuesSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  venues: z.array(VenueSchema).min(1),
  /** The recovery facility: the first level, then the cost [$M] and turns of each next level, the upkeep a year of each level. */
  facility: z.strictObject({
    start: z.number().int().min(1).max(4),
    cost: z.array(z.number().nonnegative()).length(3),
    weeks: z.array(z.number().int().min(1)).length(3),
    upkeep: z.array(z.number().nonnegative()).length(4),
  }),
  rules: z.strictObject({
    presence: share,
    inviteBase: share,
    invitePerLevel: share,
    personality: z.strictObject(Object.fromEntries(PERSONALITIES.map((p) => [p, z.number().min(-1).max(1)])) as Record<(typeof PERSONALITIES)[number], z.ZodNumber>),
    /** The affinity of a visit (relationship.json's S/M/L). */
    affinity: z.enum(['S', 'M', 'L']),
    /** The partner's fatigue taken off by a visit. */
    fatigueRecover: z.number().nonnegative(),
    /** Visits with one main a calendar week (Monday–Sunday). */
    perWeek: z.number().int().min(1),
  }),
});
export type Venues = z.infer<typeof VenuesSchema>;
