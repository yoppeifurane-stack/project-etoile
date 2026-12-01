/**
 * `content/positions.json` — position proficiency (T2-03): the starting proficiency from each
 * natural position to the others (docs/04 §5.2; blank cells draw from `blank`, a QB elsewhere is
 * `qbToOthers`, anybody else at QB is `qbFromOthers`) and the conversion drill (§5.3).
 * @see docs/04_players_abilities.md §5
 */
import { z } from 'zod';
import { VersionSchema } from './common.ts';
import { PositionSchema } from './ratings.ts';

const Pct = z.number().int().min(0).max(100);

export const PositionsSchema = z
  .strictObject({
    version: VersionSchema,
    proficiency: z.record(PositionSchema, z.partialRecord(PositionSchema, Pct)),
    blank: z.strictObject({ min: Pct, max: Pct }),
    qbFromOthers: Pct,
    qbToOthers: Pct,
    convert: z.strictObject({
      /** Proficiency gained per week of the drill. */
      weekly: z.number().int().positive(),
      /** The coach's development and the player's personality add up to ± this. */
      bonusMax: z.number().int().min(0),
      /** The drill stops at the starting proficiency + this. */
      capAboveInitial: z.number().int().positive(),
    }),
  })
  .superRefine((p, ctx) => {
    for (const [pos, row] of Object.entries(p.proficiency))
      if (row[pos as keyof typeof row] !== 100)
        ctx.addIssue({
          code: 'custom',
          path: ['proficiency', pos, pos],
          message: 'the natural position is 100',
        });
    if (p.blank.min > p.blank.max)
      ctx.addIssue({ code: 'custom', path: ['blank'], message: 'min above max' });
  });

export type Positions = z.infer<typeof PositionsSchema>;
