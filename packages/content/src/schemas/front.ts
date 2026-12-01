/**
 * `content/fronts.json` — defensive fronts: 11 slots, box membership and run fits.
 * @see docs/03_football_engine.md §3.5, §4.3, §7.2
 */
import { z } from 'zod';
import {
  DefSlotSchema,
  GapRefSchema,
  IdSchema,
  NameSchema,
  PersonnelSchema,
  VersionSchema,
  checkUniqueIds,
} from './common.ts';

export const DefPositionSchema = z.enum(['DE', 'DT', 'LB', 'CB', 'S']);

export const FrontSlotSchema = z.strictObject({
  slot: DefSlotSchema,
  position: DefPositionSchema,
  inBox: z.boolean(),
  /** Run-fit gap (relative to the offense's strong side). */
  fit: GapRefSchema.optional(),
});

export const FrontSchema = z
  .strictObject({
    id: IdSchema,
    name: NameSchema,
    nameJa: NameSchema,
    /** Base box count (before the single-high +1). Must equal the number of `inBox` slots. */
    box: z.number().int().min(4).max(11),
    /** Personnel this front is meant for (AI hint). */
    expectsPersonnel: z.array(PersonnelSchema).optional(),
    slots: z.array(FrontSlotSchema),
  })
  .superRefine((f, ctx) => {
    const names = new Set(f.slots.map((s) => s.slot));
    if (f.slots.length !== 11 || names.size !== 11) {
      ctx.addIssue({ code: 'custom', message: 'a front needs 11 distinct slots', path: ['slots'] });
    }
    const inBox = f.slots.filter((s) => s.inBox).length;
    if (inBox !== f.box) {
      ctx.addIssue({
        code: 'custom',
        message: `box is ${f.box} but ${inBox} slots are inBox`,
        path: ['box'],
      });
    }
  });

export type Front = z.infer<typeof FrontSchema>;

export const FrontsFileSchema = z
  .strictObject({ version: VersionSchema, fronts: z.array(FrontSchema).min(1) })
  .superRefine((f, ctx) => checkUniqueIds(f.fronts, 'fronts', ctx));

export type FrontsFile = z.infer<typeof FrontsFileSchema>;
