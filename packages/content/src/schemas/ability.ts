/**
 * `content/abilities/<ID>.json` — special abilities (T2-04): when they fire (hooks, conditions,
 * proc chance, limits) and what they do (the modifier operations of docs/03 §5.4).
 * @see docs/04_players_abilities.md §7.3, docs/03_football_engine.md §5.4
 */
import { z } from 'zod';
import { IdSchema, NameSchema } from './common.ts';
import { PositionSchema } from './ratings.ts';

/** The engine's hook points (kept equal to the engine's HOOK_IDS by a test). @see docs/03 §5.4 */
export const ABILITY_HOOKS = [
  'GAME_START', 'HALF_START', 'DRIVE_START', 'PLAY_START', 'PLAY_CALL', 'PRE_SNAP_READ',
  'PASS_RUSH', 'RELEASE', 'ROUTE_SEP', 'QB_READ', 'PRESSURE', 'THROW', 'CATCH', 'YAC', 'CONTACT',
  'RUN_BLOCK', 'RUN_LANE', 'FUMBLE', 'KICK', 'RETURN', 'PENALTY', 'FATIGUE', 'INJURY',
] as const; // prettier-ignore
export const AbilityHookSchema = z.enum(ABILITY_HOOKS);

const Attr = z.string().regex(/^[A-Z]{3}$/, 'attribute codes are three capital letters');
/** Checks ADD_LOGIT can reach: the engine's Prob names that take ability logits. @see docs/03 §5.4 */
export const LOGIT_CHECKS = [
  'blitzRead', 'catch', 'climb', 'coverageRead', 'escape', 'fumble', 'passDefense', 'penetration',
  'pickup', 'playActionBite', 'pocketMove', 'rally', 'release', 'runBlock', 'sackFinish',
  'screenBlock', 'sneak', 'strip', 'tackle', 'interception', 'injury',
  // Kicks (T2-05).
  'fieldGoal', 'kickoffDeep', 'kickoffShort', 'onside', 'puntFairCatch',
  // Fouls (T7-06: the fouling player's own PENALTY abilities).
  'falseStart', 'offside', 'offensiveHolding', 'defensiveHolding', 'passInterference',
  'offensivePassInterference', 'roughingThePasser',
] as const; // prettier-ignore
/** Checks REROLL can redo (T2-04). */
export const REROLL_CHECKS = [
  'catch',
  'tackle',
  'strip',
  'fumble',
  'release',
  'fieldGoal',
] as const;

/** The condition vocabulary (docs/04 §7.3). */
const BaseConditionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('ON_FIELD') }),
  z.strictObject({
    type: z.literal('DOWN_IN'),
    downs: z.array(z.number().int().min(1).max(4)).min(1),
  }),
  z.strictObject({ type: z.literal('DISTANCE_GTE'), yards: z.number().int().min(1) }),
  z.strictObject({
    type: z.literal('FIELD_ZONE'),
    zone: z.enum(['OWN_DEEP', 'MIDFIELD', 'RED_ZONE', 'GOAL_LINE']),
  }),
  z.strictObject({ type: z.literal('CLUTCH') }),
  z.strictObject({ type: z.literal('PLAYOFF') }),
  /** The holder's club plays at home (not at a neutral site; T7-25). */
  z.strictObject({ type: z.literal('HOME_GAME') }),
  /** The holder made a sack earlier in the current drive (T7-25: Spotlight). */
  z.strictObject({ type: z.literal('SACKED_THIS_DRIVE') }),
  z.strictObject({ type: z.literal('PERIOD'), periods: z.array(z.number().int().min(1)).min(1) }),
  z.strictObject({ type: z.literal('TRAILING') }),
  z.strictObject({ type: z.literal('LEADING') }),
  z.strictObject({ type: z.literal('TWO_MIN') }),
  z.strictObject({
    type: z.literal('ROUTE_CLASS'),
    classes: z.array(z.enum(['SHORT', 'INTER', 'DEEP', 'SCREEN'])).min(1),
  }),
  z.strictObject({ type: z.literal('COVERAGE_TYPE'), coverage: z.enum(['MAN', 'ZONE']) }),
  z.strictObject({ type: z.literal('ALIGNED'), slots: z.array(z.string().min(1)).min(1) }),
  z.strictObject({ type: z.literal('ENERGY_GTE'), value: z.number().min(0).max(100) }),
  z.strictObject({ type: z.literal('HURRIED') }),
  z.strictObject({ type: z.literal('ON_RUN') }),
  z.strictObject({ type: z.literal('TARGETED') }),
  /** The holder is the last tackler of the chain (CONTACT, YAC; T2-22). */
  z.strictObject({ type: z.literal('LAST_TACKLER') }),
  z.strictObject({ type: z.literal('CHEM_GTE'), value: z.number().min(0).max(100) }),
  z.strictObject({ type: z.literal('TEAMMATE_HAS_ABILITY'), ability: IdSchema }),
  /** An opponent on the field holds the ability (counters, T2-06). */
  z.strictObject({ type: z.literal('OPPONENT_HAS_ABILITY'), ability: IdSchema }),
]);

/**
 * A condition, NOT one (T2-05: "without pressure", "not on the run"), or ANY of several (T2-07:
 * "3rd down or trailing").
 */
export const AbilityConditionSchema = z.union([
  BaseConditionSchema,
  z.strictObject({ type: z.literal('NOT'), condition: BaseConditionSchema }),
  z.strictObject({ type: z.literal('ANY'), conditions: z.array(BaseConditionSchema).min(1) }),
]);

/** Uses per game / half / drive. */
const LimitsSchema = z.strictObject({
  perGame: z.number().int().positive().optional(),
  perHalf: z.number().int().positive().optional(),
  perDrive: z.number().int().positive().optional(),
});

/** What an ability does (docs/03 §5.4); `hook` limits an effect to one of the ability's hooks. */
export const AbilityEffectSchema = z
  .discriminatedUnion('op', [
    z.strictObject({ op: z.literal('ADD_ATTR'), attr: Attr, value: z.number().finite() }),
    z.strictObject({
      op: z.literal('ADD_LOGIT'),
      check: z.enum(LOGIT_CHECKS),
      value: z.number().finite(),
    }),
    z.strictObject({ op: z.literal('ADD_SEP'), value: z.number().finite() }),
    z.strictObject({ op: z.literal('ADD_TIME'), target: IdSchema, seconds: z.number().finite() }),
    /** Yards on a base such as YAC_BASE (the run after the catch, T2-10d). */
    z.strictObject({ op: z.literal('ADD_YARDS'), target: IdSchema, yards: z.number().finite() }),
    z.strictObject({ op: z.literal('SET_POLICY'), policy: IdSchema }),
    z.strictObject({
      op: z.literal('REROLL'),
      check: z.enum(REROLL_CHECKS),
      mode: z.enum(['ADVANTAGE', 'DISADVANTAGE']),
    }),
    z.strictObject({
      op: z.literal('SHIFT_ATTENTION'),
      target: z.enum(['SELF', 'SHORT', 'INTER', 'DEEP']),
      value: z.number().finite(),
    }),
    z.strictObject({ op: z.literal('FORCE_ASSIGNMENT'), rule: z.enum(['CHIP']) }),
    z.strictObject({ op: z.literal('GRANT_OPTION'), option: IdSchema }),
    z.strictObject({
      op: z.literal('TRIGGER_EVENT'),
      event: z.enum(['BREAKAWAY', 'STRIP', 'SURE_WIN']),
    }),
  ])
  .and(
    z.object({
      hook: AbilityHookSchema.optional(),
      /** TEAM: the effect is for every teammate on the field (one holder per team counts, T2-06). */
      to: z.literal('TEAM').optional(),
      /** Extra conditions of this effect alone (T2-07). */
      when: z.array(AbilityConditionSchema).optional(),
      /** Uses of this effect alone (T2-07: Maestro's certain read once a drive). */
      limits: LimitsSchema.optional(),
      /** The value grows by `onCatch` for each catch the holder makes, up to `max` (T2-07: Takeover). */
      grow: z.strictObject({ onCatch: z.number().finite(), max: z.number().finite() }).optional(),
    }),
  );

export const RARITIES = ['UNCOMMON', 'RARE', 'ELITE', 'LEGENDARY', 'NEGATIVE'] as const;

export const AbilitySchema = z
  .strictObject({
    id: IdSchema,
    name: NameSchema,
    nameJa: NameSchema,
    description: z.string().min(1),
    rarity: z.enum(RARITIES),
    category: z.enum(['POSITIVE', 'NEGATIVE', 'COMBO']),
    positions: z.array(PositionSchema).min(1),
    hooks: z.array(AbilityHookSchema).min(1),
    conditions: z.array(AbilityConditionSchema),
    effects: z.array(AbilityEffectSchema).min(1),
    /** Chance to fire when the conditions hold (1 = always, no random draw). */
    procChance: z.number().min(0).max(1),
    /** Uses per game / half / drive (null = no limit). */
    limits: LimitsSchema.nullable(),
    /** The attributes the ability is about; a physical one makes it a physical ability (energy rule). */
    relatedAttrs: z.array(Attr),
    appliesTo: z.array(z.enum(['PASS', 'RUN', 'KICK'])).optional(),
    counters: z
      .array(
        z.strictObject({
          tag: z.string().optional(),
          ability: IdSchema.optional(),
          effect: z.string().min(1),
        }),
      )
      .optional(),
    ui: z.strictObject({ icon: z.string().min(1), logTemplate: z.string().min(1) }),
    upgradeTo: IdSchema.optional(),
    /** Takes a knack (docs/02 §11.10): every positive U/R/E ability does unless `false`. */
    knack: z.boolean().optional(),
    /**
     * A main character's own ability (T7-12, ADR-011): only she holds it (her character file's
     * `ability`); never drawn, learned, upgraded into or taught.
     */
    signature: z.boolean().optional(),
    /**
     * A combo (T2-08): nobody holds it; it fires when two different players of one team on the
     * field hold one ability of each group (adjacent: next to each other on the line).
     */
    combo: z
      .strictObject({
        parts: z.array(z.array(IdSchema).min(1)).length(2),
        adjacent: z.boolean().optional(),
      })
      .optional(),
    /** How it is acquired (docs/04 §12; read by player development later). */
    acquisition: z.record(z.string(), z.unknown()).optional(),
    mvp: z.boolean().optional(),
  })
  .refine((a) => (a.category === 'COMBO') === (a.combo !== undefined), {
    message: 'a COMBO has combo parts, and only a COMBO does',
    path: ['combo'],
  });

export type AbilityDef = z.infer<typeof AbilitySchema>;
export type AbilityEffect = z.infer<typeof AbilityEffectSchema>;
export type AbilityCondition = z.infer<typeof AbilityConditionSchema>;
