/**
 * Building blocks shared by the content schemas.
 * @see docs/08_data_model.md §12, docs/03_football_engine.md §3–4
 */
import { z } from 'zod';

/** Content IDs: upper-case start, then letters/digits/underscore (e.g. `SG_DBL_SMASH`, `D4i`). */
export const IdSchema = z.string().regex(/^[A-Z][A-Za-z0-9_]*$/, 'ID must look like UPPER_SNAKE');

/** Semantic version `MAJOR.MINOR.PATCH`. */
export const VersionSchema = z
  .string()
  .regex(/^\d+\.\d+\.\d+$/, 'version must be MAJOR.MINOR.PATCH');

export const NameSchema = z.string().min(1);

/** Free-form AI hints. Never used by the resolution maths. @see docs/03 §16 */
export const AiTagsSchema = z.array(z.string().min(1));

/** Relative weight for AI play selection. */
export const WeightSchema = z.number().finite().positive();

/** Personnel groups: 1st digit RB, 2nd digit TE, WR are the rest. @see docs/03 §3.3 */
export const PERSONNEL = ['11', '12', '21', '10', '22', '13', '00'] as const;
export const PersonnelSchema = z.enum(PERSONNEL);
export type Personnel = z.infer<typeof PersonnelSchema>;

/** Number of RB / TE / WR in a personnel group. */
export function personnelCounts(p: Personnel): { rb: number; te: number; wr: number } {
  const rb = Number(p[0]);
  const te = Number(p[1]);
  return { rb, te, wr: 5 - rb - te };
}

/** Offensive player slots. S3 = fifth receiver (00), Y3 = third TE (13). @see docs/03 §3.4 */
export const OFF_SLOTS = [
  'QB',
  'RB',
  'FB',
  'X',
  'Z',
  'SL',
  'SR',
  'S3',
  'Y',
  'Y2',
  'Y3',
  'LT',
  'LG',
  'C',
  'RG',
  'RT',
] as const;
export const OffSlotSchema = z.enum(OFF_SLOTS);
export type OffSlot = z.infer<typeof OffSlotSchema>;

export const OL_SLOTS: readonly OffSlot[] = ['LT', 'LG', 'C', 'RG', 'RT'];
export const RB_SLOTS: readonly OffSlot[] = ['RB', 'FB'];
export const TE_SLOTS: readonly OffSlot[] = ['Y', 'Y2', 'Y3'];
export const WR_SLOTS: readonly OffSlot[] = ['X', 'Z', 'SL', 'SR', 'S3'];

/**
 * Defensive player slots (11 per front). Names follow `depth_charts.slot` in docs/08 §8.
 * DL_L / DL_R are the extra linemen of the goal-line front.
 */
export const DEF_SLOTS = [
  'DE_L',
  'DE_R',
  'DT_L',
  'DT_R',
  'NT',
  'DL_L',
  'DL_R',
  'OLB_L',
  'OLB_R',
  'ILB_L',
  'ILB_R',
  'MLB',
  'CB1',
  'CB2',
  'CB3',
  'CB4',
  'FS',
  'SS',
] as const;
export const DefSlotSchema = z.enum(DEF_SLOTS);
export type DefSlot = z.infer<typeof DefSlotSchema>;

/** Pass grid columns, left to right. @see docs/03 §4.2 */
export const ColumnSchema = z.enum(['WL', 'SL', 'MD', 'SR', 'WR']);
export type Column = z.infer<typeof ColumnSchema>;

/** Depth bands: Short 0–9, Intermediate 10–19, Deep 20+. @see docs/03 §4.2 */
export const DepthBandSchema = z.enum(['S', 'I', 'D']);
export type DepthBand = z.infer<typeof DepthBandSchema>;

/** Strong side = inline-TE side (right if none). @see docs/03 §4.3 */
export const RunSideSchema = z.enum(['STRONG', 'WEAK']);
export const GapSchema = z.enum(['A', 'B', 'C', 'EDGE']);
/** A run gap relative to the strong side. */
export const GapRefSchema = z.strictObject({ side: RunSideSchema, gap: GapSchema });
export type GapRef = z.infer<typeof GapRefSchema>;

/** Inclusive integer range with min ≤ max. */
export function intRange(lo: number, hi: number) {
  return z
    .strictObject({ min: z.number().int().min(lo).max(hi), max: z.number().int().min(lo).max(hi) })
    .refine((r) => r.min <= r.max, 'min must be ≤ max');
}

/** Adds an issue at `[listKey, i, 'id']` for every repeated id in a list. */
export function checkUniqueIds(
  items: readonly { id: string }[],
  listKey: string,
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  items.forEach((item, i) => {
    if (seen.has(item.id)) {
      ctx.addIssue({
        code: 'custom',
        message: `duplicate id "${item.id}"`,
        path: [listKey, i, 'id'],
      });
    }
    seen.add(item.id);
  });
}
