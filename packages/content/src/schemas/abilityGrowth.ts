/**
 * `content/ability_growth.json` — how players gain and lose abilities after they are made (T4-12):
 * the epiphany of the week (level of the ability's attributes, playing time, practice and veterans),
 * the promotion line and the awakening at the season's end, and the loss of physical abilities.
 * The lines themselves are the abilities' `upgradeTo`. @see docs/04_players_abilities.md §12
 */
import { z } from 'zod';
import { VersionSchema } from './common.ts';

const Share = z.number().min(0).max(1);
const Level = z.number().min(0).max(100);
const Epiphany = z.strictObject({ minLevel: Level, chance: Share });
const Thermo = z.strictObject({
  range: z.tuple([z.number().min(0), z.number().min(0)]),
  high: z.number().positive(),
  low: z.number().positive(),
});
const Promotion = z.strictObject({
  minLevel: Level,
  minGames: z.number().int().min(0),
  chance: Share,
});

export const AbilityGrowthSchema = z.strictObject({
  version: VersionSchema,
  /** Positive abilities a player may hold (docs/08 slot 1..5). */
  maxPositive: z.number().int().positive(),
  epiphany: z.strictObject({
    /** By the ability's rarity: the least mean of its related attributes, the weekly chance. */
    rarities: z.strictObject({ UNCOMMON: Epiphany, RARE: Epiphany, ELITE: Epiphany }),
    /** The week's snaps against the most of her unit, for the week to count. */
    minSnapShare: Share,
    /** × when the week's practice (team drills or her menu) trains a related attribute. */
    practiceMatch: z.number().positive(),
    /** From this age, × `veteranSkill` for abilities with no physical attribute. */
    veteranAge: z.number().int().positive(),
    veteranSkill: z.number().positive(),
  }),
  /** By the holder's rarity: the line to the next one (`upgradeTo`) at the season's end. */
  promotion: z.strictObject({ RARE: Promotion, ELITE: Promotion }),
  /** An Elite with a historic season (one of the awards) wakes to her line's Legendary. */
  awakening: z.strictObject({
    awards: z.array(z.string().min(1)).min(1),
    minLevel: Level,
    chance: Share,
  }),
  /**
   * docs/05 §7.2: the league's holders of a rarity (% of the roster; LEGENDARY a number of players,
   * D-20) and positives a starter; out of `range`, × `high` (above) or × `low` (below) on the next
   * class's rate (RARE, ELITE, LEGENDARY, NEGATIVE = the red ability's rate, T4-18) / the week's epiphany.
   */
  thermostat: z.strictObject({
    LEGENDARY: Thermo,
    ELITE: Thermo,
    RARE: Thermo,
    NEGATIVE: Thermo,
    positivePerStarter: Thermo,
  }),
  /** By rarity: a physical ability goes once its physical attributes' mean is under this, in decline. */
  loss: z.strictObject({ UNCOMMON: Level, RARE: Level, ELITE: Level, LEGENDARY: Level }),
  /**
   * Knacks (docs/02 §11.10, T6-11): × (1 + `perLevel` × Lv) on the ability's epiphany; at `maxLevel`
   * the special training (learning points) teaches it for sure. The AI clubs' players get a level
   * a week with `aiPerWeek` (on the week an epiphany could happen), the user's from the events.
   */
  knack: z.strictObject({
    perLevel: z.number().min(0),
    maxLevel: z.number().int().positive(),
    /** Knack points a level (T7-01, ADR-009): an event's levels and the AI's weekly knack are points. */
    pointsPerLevel: z.number().int().positive(),
    aiPerWeek: Share,
  }),
});

export type AbilityGrowth = z.infer<typeof AbilityGrowthSchema>;
