/**
 * `content/routes.json` — the route library.
 * @see docs/03_football_engine.md §6.1
 */
import { z } from 'zod';
import { IdSchema, NameSchema, VersionSchema, checkUniqueIds, intRange } from './common.ts';

export const RouteClassSchema = z.enum(['SHORT', 'INTER', 'DEEP', 'SCREEN']);
export type RouteClass = z.infer<typeof RouteClassSchema>;

/** Lateral move from the alignment column. `cols` (number of columns) only for IN / OUT. */
export const LateralSchema = z
  .strictObject({
    dir: z.enum(['NONE', 'IN', 'OUT', 'CROSS', 'MIDDLE', 'BF']),
    cols: intRange(1, 4).optional(),
  })
  .superRefine((l, ctx) => {
    if (l.cols && l.dir !== 'IN' && l.dir !== 'OUT') {
      ctx.addIssue({
        code: 'custom',
        message: `cols is only for IN / OUT, not ${l.dir}`,
        path: ['cols'],
      });
    }
  });

export const RouteSchema = z
  .strictObject({
    id: IdSchema,
    name: NameSchema,
    nameJa: NameSchema,
    /** Depth in yards (negative = behind the LOS). */
    depth: z.number().finite().min(-10).max(50),
    /** Seconds from the snap until the route can be thrown to. */
    readyTime: z.number().finite().positive().max(5),
    lateral: LateralSchema,
    class: RouteClassSchema,
    /** Base separation vs man (yd). `null` for screens. */
    baseMan: z.number().finite().nullable(),
    /** Separation adjustment vs zone (yd). `null` for screens. */
    zoneBonus: z.number().finite().nullable(),
    yacBase: z.number().finite().min(0),
    sideline: z.boolean(),
    /** Rub route (mesh etc.): gets `man.rubBonus` when the concept has a rub. @see docs/03 §6.4 */
    isRub: z.boolean().optional(),
    /** Catch depth range when it is decided at throw time (e.g. GO 25–40). */
    catchDepth: intRange(0, 70).optional(),
    /** Screens only: how many linemen release to block for the screen (docs/03 §6.10.2, T1-11). */
    screenOl: z.number().int().min(0).max(5).optional(),
    /**
     * The quick route this one turns into when it is the hot route against a read blitz (a sight
     * adjust, T20-05): a route id of this file, quicker than this one. @see docs/03 §5.5 step 4
     */
    sightAdjust: IdSchema.optional(),
  })
  .superRefine((r, ctx) => {
    const screen = r.class === 'SCREEN';
    if (screen !== (r.screenOl !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        message: screen ? 'screenOl is required for screens' : 'screenOl is for screens only',
        path: ['screenOl'],
      });
    }
    for (const key of ['baseMan', 'zoneBonus'] as const) {
      if (screen !== (r[key] === null)) {
        ctx.addIssue({
          code: 'custom',
          message: screen ? `${key} must be null for screens` : `${key} is required`,
          path: [key],
        });
      }
    }
  });

export type Route = z.infer<typeof RouteSchema>;

export const RoutesFileSchema = z
  .strictObject({ version: VersionSchema, routes: z.array(RouteSchema).min(1) })
  .superRefine((f, ctx) => {
    checkUniqueIds(f.routes, 'routes', ctx);
    f.routes.forEach((r, i) => {
      if (r.sightAdjust === undefined) return;
      const to = f.routes.find((x) => x.id === r.sightAdjust);
      if (!to || to.class === 'SCREEN' || to.sightAdjust !== undefined || to.readyTime >= r.readyTime)
        ctx.addIssue({
          code: 'custom',
          message: `sightAdjust ${r.sightAdjust}: must be a quicker route without its own sight adjust`,
          path: ['routes', i, 'sightAdjust'],
        });
    });
  });

export type RoutesFile = z.infer<typeof RoutesFileSchema>;
