/**
 * `content/rules.json` — the league rule set.
 * @see docs/03_football_engine.md §2 (structure in §2.4)
 */
import { z } from 'zod';
import { VersionSchema } from './common.ts';

const Points = z.number().int().min(0).max(10);
/** Yards from a goal line, on the field (1–99). */
const Spot = z.number().int().min(1).max(99);
const Seconds = z.number().int().positive();
const Regulation = z.number().int().min(1).max(4);

export const RuleSetSchema = z.strictObject({
  version: VersionSchema,
  game: z.strictObject({ periods: z.literal(4), periodSeconds: Seconds }),
  downs: z.strictObject({ count: z.number().int().min(1), toGain: z.number().int().positive() }),
  scoring: z.strictObject({
    touchdown: Points,
    patKick: Points,
    twoPoint: Points,
    fieldGoal: Points,
    safety: Points,
  }),
  /** Snap spots, in yards from the defending goal line. */
  pat: z.strictObject({ kickSpot: Spot, twoPointSpot: Spot }),
  kickoff: z.strictObject({
    /** Kicking team's own yard line. */
    spot: Spot,
    /** Receiving team's yard line after a touchback. */
    touchbackSpot: Spot,
    /** Landing zone = goal line to this many yards out. */
    landingZoneDepth: Spot,
    /** Receiving team's yard line when the kick lands short of the landing zone. */
    shortSpot: Spot,
    onsideAnytime: z.boolean(),
  }),
  /** Field goals: holder's depth behind the LOS, and the least a miss gives the opponent. @see docs/03 §5.6 row 8 */
  fieldGoal: z.strictObject({ snapDepth: z.number().int().min(1).max(15), missMinSpot: Spot }),
  /** Kicking team's own yard line. A touchback on this kick uses `kickoff.touchbackSpot`. */
  safetyFreeKickSpot: Spot,
  /** Penalty yardage by foul, from the previous spot (docs/03 §9.1, T1-15). DPI is a spot foul. */
  penalties: z.strictObject({
    falseStart: z.number().int().min(0).max(30),
    offside: z.number().int().min(0).max(30),
    delayOfGame: z.number().int().min(0).max(30),
    offensiveHolding: z.number().int().min(0).max(30),
    defensiveHolding: z.number().int().min(0).max(30),
    offensivePassInterference: z.number().int().min(0).max(30),
    roughingThePasser: z.number().int().min(0).max(30),
  }),
  punt: z.strictObject({ touchbackSpot: Spot, fairCatch: z.boolean() }),
  turnoverTouchbackSpot: Spot,
  timeouts: z.strictObject({
    perHalf: z.number().int().min(0),
    perOvertime: z.number().int().min(0),
  }),
  twoMinuteWarning: z.strictObject({ seconds: Seconds, periods: z.array(Regulation) }),
  playClock: z.strictObject({ normal: Seconds, afterStoppage: Seconds }),
  /** When an out-of-bounds play fully stops the clock (otherwise it restarts on the ready signal). */
  outOfBoundsFullStop: z.array(z.strictObject({ period: Regulation, underSeconds: Seconds })),
  overtime: z.strictObject({
    regular: z.strictObject({
      periodSeconds: Seconds,
      maxPeriods: z.number().int().min(1),
      guaranteePossession: z.boolean(),
      tiesAllowed: z.boolean(),
    }),
    /** Playoff periods repeat until there is a winner. */
    playoff: z.strictObject({
      periodSeconds: Seconds,
      guaranteePossession: z.boolean(),
      tiesAllowed: z.literal(false),
    }),
  }),
});

export type RuleSet = z.infer<typeof RuleSetSchema>;
