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
    /**
     * The fronts this one replaces now and then (T7-06): when the personnel calls for one of
     * them, the coach lines up in this front instead with chance `balance.ai.altFrontShare[id]`.
     * @see docs/03 §11.3
     */
    alternateOf: z.array(IdSchema).optional(),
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
  .superRefine((f, ctx) => {
    checkUniqueIds(f.fronts, 'fronts', ctx);
    const ids = new Set(f.fronts.map((x) => x.id));
    f.fronts.forEach((x, i) =>
      (x.alternateOf ?? []).forEach((of, j) => {
        if (!ids.has(of) || of === x.id)
          ctx.addIssue({
            code: 'custom',
            message: `alternateOf must name another front ("${of}")`,
            path: ['fronts', i, 'alternateOf', j],
          });
      }),
    );
  });

export type FrontsFile = z.infer<typeof FrontsFileSchema>;
