/**
 * `content/archetypes.json` — play styles (T2-02): by display-stat group, template vectors of
 * relative strengths (display stat keys, or attribute codes where the display stats are too
 * coarse) and the neutral style for players without a clear profile. A label only: the engine
 * never reads it. `content/schemes.json` — what each play family asks of each position group,
 * for the scheme fit.
 * @see docs/04_players_abilities.md §6
 */
import { z } from 'zod';
import { PersonnelSchema, VersionSchema } from './common.ts';
import { PASS_FAMILIES, RUN_FAMILIES } from './play.ts';

const Key = z.string().regex(/^[A-Z][A-Z_]*$/);
const Group = z.string().regex(/^[A-Z]+$/);

export const ArchetypesSchema = z
  .strictObject({
    version: VersionSchema,
    /** A profile flatter than this (RMS of the display stats around their mean) is neutral. */
    neutralRms: z.number().min(0),
    groups: z.record(
      Group,
      z.strictObject({
        neutral: Key,
        archetypes: z
          .array(
            z.strictObject({
              id: Key,
              ja: z.string().min(1),
              template: z.record(Key, z.number().finite()),
            }),
          )
          .min(1),
      }),
    ),
  })
  .superRefine((a, ctx) => {
    for (const [g, v] of Object.entries(a.groups)) {
      const ids = v.archetypes.map((x) => x.id);
      if (!ids.includes(v.neutral))
        ctx.addIssue({
          code: 'custom',
          path: ['groups', g, 'neutral'],
          message: `${v.neutral} is not one of the group's styles`,
        });
      if (new Set(ids).size !== ids.length)
        ctx.addIssue({
          code: 'custom',
          path: ['groups', g, 'archetypes'],
          message: 'duplicate style',
        });
    }
  });

/** Defensive families for the scheme fit: blitzes, and the man and zone calls without a blitz. */
export const DEF_FAMILIES = ['BLITZ', 'MAN', 'ZONE'] as const;
export const SCHEME_FAMILIES = [...PASS_FAMILIES, ...RUN_FAMILIES, ...DEF_FAMILIES] as const;

const Weights = z
  .record(z.string().regex(/^[A-Z]{3}$/), z.number().positive().max(1))
  .refine(
    (w) => Math.abs(Object.values(w).reduce((a, b) => a + b, 0) - 1) < 1e-9,
    'weights must add up to 1',
  );

export const SchemesSchema = z.strictObject({
  version: VersionSchema,
  /** Fit = 50 + fitScale × (value with the team's usage − value with the default plans'), within 0–100. */
  fitScale: z.number().positive(),
  /** Calls drawn per situation when measuring how often a team uses each family. */
  samples: z.number().int().positive(),
  /** Situations the usage is measured in, with their share of snaps. */
  situations: z
    .array(
      z.strictObject({
        down: z.number().int().min(1).max(4),
        toGo: z.number().int().min(1).max(30),
        ballOn: z.number().int().min(1).max(99),
        weight: z.number().positive(),
      }),
    )
    .min(1),
  /** Offensive personnel the defense sees, with their shares (defensive usage). */
  personnel: z
    .array(z.strictObject({ personnel: PersonnelSchema, weight: z.number().positive() }))
    .min(1),
  /** Family → position group → the attributes that count (weights add up to 1). */
  relevance: z.partialRecord(z.enum(SCHEME_FAMILIES), z.record(Group, Weights)),
});

export type Archetypes = z.infer<typeof ArchetypesSchema>;
export type Schemes = z.infer<typeof SchemesSchema>;
export type SchemeFamily = (typeof SCHEME_FAMILIES)[number];
