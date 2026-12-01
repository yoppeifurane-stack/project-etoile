/**
 * `content/run_concepts.json` — run concepts (target gaps, scheme, lane base values).
 * @see docs/03_football_engine.md §7.1, §7.4
 */
import { z } from 'zod';
import { GapRefSchema, IdSchema, NameSchema, VersionSchema, checkUniqueIds } from './common.ts';

export const RunSchemeSchema = z.enum(['ZONE', 'GAP', 'DELAY', 'REACH', 'PUSH']);
export type RunScheme = z.infer<typeof RunSchemeSchema>;

export const RunConceptSchema = z.strictObject({
  id: IdSchema,
  name: NameSchema,
  nameJa: NameSchema,
  scheme: RunSchemeSchema,
  targetGaps: z.array(GapRefSchema).min(1),
  /** `conceptBase[concept][lane]` of docs/03 §7.4. */
  laneBase: z.strictObject({
    main: z.number().finite(),
    bounce: z.number().finite(),
    cutback: z.number().finite(),
  }),
  /** Backside linemen who pull (Power: guard, Counter: guard + tackle). */
  pullers: z.array(z.enum(['BACKSIDE_G', 'BACKSIDE_T'])).optional(),
});

export type RunConcept = z.infer<typeof RunConceptSchema>;

export const RunConceptsFileSchema = z
  .strictObject({ version: VersionSchema, concepts: z.array(RunConceptSchema).min(1) })
  .superRefine((f, ctx) => checkUniqueIds(f.concepts, 'concepts', ctx));

export type RunConceptsFile = z.infer<typeof RunConceptsFileSchema>;
