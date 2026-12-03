/**
 * `content/plays/offense/*.json` and `content/plays/defense/*.json`.
 * References to other files (formation, routes, run concept, front, coverage, roles)
 * are checked by tools/content-lint (T0-07), not here.
 * @see docs/03_football_engine.md §16, §6.2, docs/08_data_model.md §12
 */
import { z } from 'zod';
import {
  AiTagsSchema,
  DefSlotSchema,
  IdSchema,
  NameSchema,
  OL_SLOTS,
  OffSlotSchema,
  PersonnelSchema,
  WeightSchema,
  type DefSlot,
  type OffSlot,
} from './common.ts';
import { FieldSideSchema, ROLE_MAN, ROLE_RUSH } from './coverage.ts';

// ---------------------------------------------------------------- offense

/** Dropback types. @see docs/03 §6.2.3 */
export const DropSchema = z.enum([
  'SG_QUICK',
  'SG_3',
  'SG_5',
  'UC_3',
  'UC_5',
  'UC_7',
  'PA_UC',
  'PA_SG',
  'BOOT',
]);
/** Protection schemes. @see docs/03 §6.2.1 */
export const ProtectionSchema = z.enum(['FIVE', 'SLIDE_6', 'MAX_7']);

/** Play families of the coach AI (`SITUATION_FIT` rows). @see docs/03 §11.2 */
export const PASS_FAMILIES = [
  'QUICK',
  'INTERMEDIATE',
  'DEEP_SHOT',
  'SCREEN',
  'PLAY_ACTION',
] as const;
export const RUN_FAMILIES = ['RUN_INSIDE', 'RUN_OUTSIDE', 'DRAW'] as const;
export type PlayFamily = (typeof PASS_FAMILIES)[number] | (typeof RUN_FAMILIES)[number];

/** Drops that include a run fake; used by (and only by) the PLAY_ACTION family. @see docs/03 §6.2.3 */
export const PA_DROPS = ['PA_UC', 'PA_SG', 'BOOT'] as const;

/**
 * Free (non-blitzCheck) routes per protection. The 5 eligible players who do not run
 * a free route stay in to block (blitzCheck = block first, release if no blitz).
 * @see docs/03 §6.2.1
 */
export const FREE_ROUTES_BY_PROTECTION = { FIVE: 5, SLIDE_6: 4, MAX_7: 3 } as const;
export const PlayFamilySchema = z.enum([...PASS_FAMILIES, ...RUN_FAMILIES]);

export const RouteAssignmentSchema = z.strictObject({
  route: IdSchema,
  /** Stays in to block if a blitz comes, otherwise releases (RB check-release). */
  blitzCheck: z.boolean().optional(),
});

export const OffPlaySchema = z
  .strictObject({
    id: IdSchema,
    name: NameSchema,
    nameJa: NameSchema,
    formation: IdSchema,
    personnel: PersonnelSchema,
    kind: z.enum(['PASS', 'RUN']),
    family: PlayFamilySchema,
    drop: DropSchema.optional(),
    protection: ProtectionSchema.optional(),
    routes: z.partialRecord(OffSlotSchema, RouteAssignmentSchema).optional(),
    /** QB read order. Every entry must have a route. */
    progression: z.array(OffSlotSchema).optional(),
    run: z.strictObject({ concept: IdSchema, carrier: OffSlotSchema }).optional(),
    aiTags: AiTagsSchema,
    baseWeight: WeightSchema,
  })
  .superRefine((p, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', message, path });
    const isPass = p.kind === 'PASS';
    const passFamily = (PASS_FAMILIES as readonly string[]).includes(p.family);
    if (isPass !== passFamily) issue(['family'], `${p.family} is not a ${p.kind} family`);

    const passOnly = ['drop', 'protection', 'routes', 'progression'] as const;
    if (isPass) {
      for (const key of passOnly)
        if (p[key] === undefined) issue([key], `${key} is required for PASS`);
      if (p.run !== undefined) issue(['run'], 'run is only for RUN plays');
    } else {
      for (const key of passOnly)
        if (p[key] !== undefined) issue([key], `${key} is only for PASS plays`);
      if (p.run === undefined) issue(['run'], 'run is required for RUN');
      else if (OL_SLOTS.includes(p.run.carrier))
        issue(['run', 'carrier'], 'a lineman cannot carry');
    }

    const routes = p.routes ?? {};
    const routed = Object.keys(routes) as OffSlot[];
    if (isPass && p.routes && routed.length === 0) issue(['routes'], 'at least one route');
    for (const s of routed)
      if (OL_SLOTS.includes(s)) issue(['routes', s], 'linemen do not run routes');

    const seen = new Set<OffSlot>();
    (p.progression ?? []).forEach((s, i) => {
      if (!routed.includes(s)) issue(['progression', i], `${s} has no route`);
      if (seen.has(s)) issue(['progression', i], `${s} appears twice`);
      seen.add(s);
    });
    if (isPass && p.progression?.length === 0) issue(['progression'], 'at least one read');

    if (p.drop !== undefined) {
      const paDrop = (PA_DROPS as readonly string[]).includes(p.drop);
      if (paDrop !== (p.family === 'PLAY_ACTION')) {
        issue(
          ['drop'],
          paDrop ? `${p.drop} is only for PLAY_ACTION` : 'PLAY_ACTION needs PA_UC, PA_SG or BOOT',
        );
      }
    }
    if (p.protection !== undefined) {
      const free = Object.values(routes).filter((r) => !r.blitzCheck).length;
      const want = FREE_ROUTES_BY_PROTECTION[p.protection];
      if (free !== want)
        issue(['protection'], `${p.protection} needs ${want} free routes, got ${free}`);
    }
  });

export type OffPlay = z.infer<typeof OffPlaySchema>;

// ---------------------------------------------------------------- defense

/** A call with this many rushers or more is a blitz and carries a `blitz` label. @see docs/03 §6.2.1 */
export const BLITZ_MIN_RUSHERS = 5;

/** Man-coverage target, resolved against the offense's alignment at the snap. */
export const ManTargetSchema = z.strictObject({
  kind: z.enum(['OUTSIDE', 'SLOT', 'TE', 'BACK']),
  side: z.enum(['L', 'R']).optional(),
  /**
   * A particular receiver slot, matched before everything else (the CB shadow of the game plan,
   * set at the snap: docs/03 §11.3, T3-08a). Not used in the content files.
   */
  receiver: OffSlotSchema.optional(),
});

export const DefAssignmentSchema = z.strictObject({
  /** Role id from coverages.json (`RUSH`, `MAN`, zone roles, `SPY`, ...). */
  role: IdSchema,
  side: FieldSideSchema.optional(),
  manTarget: ManTargetSchema.optional(),
  /** Press at the line (MAN only; default off coverage). @see docs/03 §6.3 */
  press: z.boolean().optional(),
});

export const DefCallSchema = z
  .strictObject({
    id: IdSchema,
    name: NameSchema,
    nameJa: NameSchema,
    front: IdSchema,
    coverage: IdSchema,
    /** Blitz label for records (docs/03 §13.1). Required iff `BLITZ_MIN_RUSHERS`+ rush. */
    blitz: IdSchema.optional(),
    /** Role of every slot of the front (all 11). */
    assignments: z.partialRecord(DefSlotSchema, DefAssignmentSchema),
    aiTags: AiTagsSchema,
    baseWeight: WeightSchema,
  })
  .superRefine((d, ctx) => {
    const entries = Object.entries(d.assignments) as [
      DefSlot,
      z.infer<typeof DefAssignmentSchema>,
    ][];
    if (entries.length !== 11) {
      ctx.addIssue({
        code: 'custom',
        message: `expected 11 assignments, got ${entries.length}`,
        path: ['assignments'],
      });
    }
    const rushers = entries.filter(([, a]) => a.role === ROLE_RUSH).length;
    if (rushers >= BLITZ_MIN_RUSHERS !== (d.blitz !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        message:
          d.blitz === undefined
            ? `${rushers} rushers: blitz label required`
            : `${rushers} rushers is not a blitz`,
        path: ['blitz'],
      });
    }
    if (rushers < 3 || rushers > 7) {
      ctx.addIssue({
        code: 'custom',
        message: `3–7 rushers required, got ${rushers}`,
        path: ['assignments'],
      });
    }
    for (const [slot, a] of entries) {
      const isMan = a.role === ROLE_MAN;
      if (isMan !== (a.manTarget !== undefined)) {
        ctx.addIssue({
          code: 'custom',
          message: isMan ? 'MAN needs a manTarget' : 'manTarget is only for MAN',
          path: ['assignments', slot, 'manTarget'],
        });
      }
      if (a.press !== undefined && !isMan) {
        ctx.addIssue({
          code: 'custom',
          message: 'press is only for MAN',
          path: ['assignments', slot, 'press'],
        });
      }
    }
  });

export type DefCall = z.infer<typeof DefCallSchema>;
