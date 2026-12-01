/**
 * `content/factors.ja.json` — display labels for probability contributions (FactorLog keys).
 * Keys look like `check.factor` (e.g. `catch.receiver`); abilities use `ability:<ID>`.
 * @see docs/03_football_engine.md §5.3, §13.2
 */
import { z } from 'zod';
import { VersionSchema } from './common.ts';

export const FactorKeySchema = z
  .string()
  .regex(
    /^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)*$|^ability:[A-Z][A-Z0-9_]*$/,
    'key must look like check.factor',
  );

export const FactorLabelsSchema = z.strictObject({
  version: VersionSchema,
  labels: z.record(FactorKeySchema, z.string().min(1)),
});

export type FactorLabels = z.infer<typeof FactorLabelsSchema>;
