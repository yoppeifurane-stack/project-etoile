/**
 * `content/formations/*.json` — offensive formations.
 * One formation may support several personnel groups (e.g. Singleback 12 / 11),
 * so the slot alignment is given per personnel variant.
 * @see docs/03_football_engine.md §3.3–3.4, §4.2
 */
import { z } from 'zod';
import {
  IdSchema,
  NameSchema,
  OL_SLOTS,
  OffSlotSchema,
  PersonnelSchema,
  RB_SLOTS,
  TE_SLOTS,
  WR_SLOTS,
  personnelCounts,
  type OffSlot,
  type Personnel,
} from './common.ts';

export const QbAlignmentSchema = z.enum(['UNDER_CENTER', 'SHOTGUN', 'PISTOL']);

/**
 * Where a slot lines up: a pass-grid column (WL..WR), inline next to a tackle,
 * in the backfield (BF), or on the offensive line (OL, linemen only).
 */
export const AlignmentSchema = z.enum([
  'WL',
  'SL',
  'MD',
  'SR',
  'WR',
  'INLINE_L',
  'INLINE_R',
  'BF',
  'OL',
]);
export type Alignment = z.infer<typeof AlignmentSchema>;

const VariantSchema = z.partialRecord(OffSlotSchema, AlignmentSchema);

function checkVariant(
  personnel: Personnel,
  slots: Partial<Record<OffSlot, Alignment>>,
  ctx: z.RefinementCtx,
): void {
  const path = ['variants', personnel];
  const present = Object.keys(slots) as OffSlot[];
  const count = (group: readonly OffSlot[]) => present.filter((s) => group.includes(s)).length;
  const fail = (message: string) => ctx.addIssue({ code: 'custom', message, path });

  if (present.length !== 11) fail(`expected 11 slots, got ${present.length}`);
  if (!present.includes('QB')) fail('QB slot is required');
  for (const s of present) {
    const isOl = OL_SLOTS.includes(s);
    if (isOl !== (slots[s] === 'OL')) fail(`${s}: only linemen (and all linemen) align on OL`);
  }
  const want = personnelCounts(personnel);
  const got = {
    rb: count(RB_SLOTS),
    te: count(TE_SLOTS),
    wr: count(WR_SLOTS),
    ol: count(OL_SLOTS),
  };
  if (got.ol !== 5) fail('all five line slots (LT LG C RG RT) are required');
  if (got.rb !== want.rb || got.te !== want.te || got.wr !== want.wr) {
    fail(
      `personnel ${personnel} needs RB ${want.rb} / TE ${want.te} / WR ${want.wr}, ` +
        `slots give ${got.rb} / ${got.te} / ${got.wr}`,
    );
  }
}

export const FormationSchema = z
  .strictObject({
    id: IdSchema,
    name: NameSchema,
    nameJa: NameSchema,
    qb: QbAlignmentSchema,
    variants: z.partialRecord(PersonnelSchema, VariantSchema),
  })
  .superRefine((f, ctx) => {
    const entries = Object.entries(f.variants) as [
      Personnel,
      Partial<Record<OffSlot, Alignment>>,
    ][];
    if (entries.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'at least one personnel variant',
        path: ['variants'],
      });
    }
    for (const [p, slots] of entries) checkVariant(p, slots, ctx);
  });

export type Formation = z.infer<typeof FormationSchema>;
