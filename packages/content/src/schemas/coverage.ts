/**
 * `content/coverages.json` — zone role templates (cell responsibilities) and coverages.
 * @see docs/03_football_engine.md §6.5.1–6.5.2
 */
import { z } from 'zod';
import {
  DepthBandSchema,
  IdSchema,
  NameSchema,
  VersionSchema,
  checkUniqueIds,
  intRange,
} from './common.ts';

/** Reserved role ids that defensive calls rely on. */
export const ROLE_MAN = 'MAN';
export const ROLE_RUSH = 'RUSH';
/**
 * The QB spy: set by the defensive game plan at the snap (`qbSpy`, T3-08a, docs/03 §6.5.2), not
 * written in a call, so a library without a spy call still uses it.
 */
export const ROLE_SPY = 'SPY';

export const RoleKindSchema = z.enum(['DEEP_ZONE', 'UNDER_ZONE', 'MAN', 'RUSH', 'SPY']);
export type RoleKind = z.infer<typeof RoleKindSchema>;

/**
 * Column relative to the side the role is assigned to:
 * W / S = wide / slot on the same side, S_FAR / W_FAR = on the other side, MD = middle.
 */
export const RelColumnSchema = z.enum(['W', 'S', 'MD', 'S_FAR', 'W_FAR']);

export const RespCellSchema = z.strictObject({
  col: RelColumnSchema,
  depth: DepthBandSchema,
  /** Responsibility 0..1. */
  resp: z.number().finite().min(0).max(1),
});

const isZone = (k: RoleKind) => k === 'DEEP_ZONE' || k === 'UNDER_ZONE';

export const RoleTemplateSchema = z
  .strictObject({
    id: IdSchema,
    nameJa: NameSchema,
    kind: RoleKindSchema,
    cells: z.array(RespCellSchema),
  })
  .superRefine((r, ctx) => {
    if (isZone(r.kind) && r.cells.length === 0) {
      ctx.addIssue({ code: 'custom', message: 'zone roles need cells', path: ['cells'] });
    }
    if (!isZone(r.kind) && r.cells.length > 0) {
      ctx.addIssue({ code: 'custom', message: `${r.kind} roles have no cells`, path: ['cells'] });
    }
  });

export type RoleTemplate = z.infer<typeof RoleTemplateSchema>;

/** L / R = that side, M = middle of the field. */
export const FieldSideSchema = z.enum(['L', 'M', 'R']);

export const CoverageSchema = z.strictObject({
  id: IdSchema,
  name: NameSchema,
  nameJa: NameSchema,
  /** Deep safety look; disguise swaps single-high ⇔ two-high. @see docs/03 §5.5 */
  shell: z.enum(['ZERO', 'SINGLE_HIGH', 'TWO_HIGH']),
  under: z.enum(['ZONE', 'MAN']),
  typicalRush: intRange(3, 7),
  /** The zone roles this coverage uses (deep and underneath). */
  zones: z.array(z.strictObject({ role: IdSchema, side: FieldSideSchema })),
  /** The coverage it looks like when disguised (another coverage id). @see docs/03 §5.5, T1-16 */
  disguiseAs: IdSchema,
});

export type Coverage = z.infer<typeof CoverageSchema>;

export const CoveragesFileSchema = z
  .strictObject({
    version: VersionSchema,
    roles: z.array(RoleTemplateSchema).min(1),
    coverages: z.array(CoverageSchema).min(1),
  })
  .superRefine((f, ctx) => {
    checkUniqueIds(f.roles, 'roles', ctx);
    checkUniqueIds(f.coverages, 'coverages', ctx);
    const kinds = new Map(f.roles.map((r) => [r.id, r.kind]));
    for (const [id, kind] of [
      [ROLE_MAN, 'MAN'],
      [ROLE_RUSH, 'RUSH'],
    ] as const) {
      if (kinds.get(id) !== kind) {
        ctx.addIssue({
          code: 'custom',
          message: `role "${id}" of kind ${kind} is required`,
          path: ['roles'],
        });
      }
    }
    const ids = new Set(f.coverages.map((c) => c.id));
    f.coverages.forEach((c, ci) => {
      if (!ids.has(c.disguiseAs) || c.disguiseAs === c.id)
        ctx.addIssue({
          code: 'custom',
          message: `disguiseAs must be another coverage ("${c.disguiseAs}")`,
          path: ['coverages', ci, 'disguiseAs'],
        });
      c.zones.forEach((z, zi) => {
        const kind = kinds.get(z.role);
        if (kind === undefined || !isZone(kind)) {
          ctx.addIssue({
            code: 'custom',
            message:
              kind === undefined ? `unknown role "${z.role}"` : `"${z.role}" is not a zone role`,
            path: ['coverages', ci, 'zones', zi, 'role'],
          });
        }
      });
    });
  });

export type CoveragesFile = z.infer<typeof CoveragesFileSchema>;
