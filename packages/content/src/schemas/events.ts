/**
 * Events and relationships (docs/02 §11.4, §11.5, §11.8, ADR-008, T6-09): packs of events
 * (`content/events/<pack>.json`, the text in Japanese inside the content) and the amounts of the
 * relationship layer (`relationship.json`; the match engine's `balance.json` stays the engine's).
 * @see docs/02_gdd.md §11.8
 */
import { z } from 'zod';
import { PERSONALITIES } from './generation.ts';
import { PositionSchema } from './ratings.ts';

export const EVENT_KINDS = [
  'STORY',
  'DAILY',
  'DATE',
  'FANSERVICE',
  'GENERIC',
  'PRACTICE',
  'MATCH',
  'SEASON',
  'GROUP',
  'RIVAL',
  // A message that arrives while studying (T15-04, docs/02 §10.12 の3).
  'MESSAGE',
] as const;
/**
 * How an event starts: an action of a night or a day off, on its own when a slot begins, or a
 * message during a learning session (LEARNING, T15-04: `message`, no scenes).
 */
export const EVENT_TRIGGERS = ['TALK', 'OUTING', 'COACHING', 'AUTO', 'LEARNING'] as const;
export const EVENT_LOCATIONS = [
  'office', 'locker', 'practice_field', 'stadium', 'gym', 'cafeteria', 'city', 'cafe', 'hotel', 'airport', 'beach', 'camp',
  // The outings' places (docs/02 §11.9, T6-10).
  'cinema', 'aquarium', 'night_view', 'shopping', 'amusement_park', 'museum', 'bowling', 'food_stall', 'drive',
  // The romance's places (T7-17): new outings, the summer festival, her apartment.
  'night_drive', 'onsen', 'night_pool', 'cruise', 'festival', 'apartment',
  // The learning screen's daytime place (T9-02).
  'library',
  // The intimate spots (ADR-018, Phase 13): the recovery facility's rooms and the spa resort.
  'sauna', 'pool', 'jacuzzi', 'massage', 'spa',
  // The streets of Paris (ADR-020, T14-04): without their own art they show `city`.
  'city_montmartre', 'city_marais', 'city_seine', 'city_saint_germain', 'city_champs', 'city_canal',
] as const; // prettier-ignore
export const EVENT_EXPRESSIONS = [
  'NORMAL',
  'SMILE',
  'SERIOUS',
  'FRUSTRATED',
  'SHY',
  'SURPRISED',
] as const;
const DAY_KINDS = ['RECOVERY', 'OFF', 'PRACTICE', 'TRAVEL', 'GAME', 'PRESEASON_GAME'] as const;
const PHASES = ['OFFSEASON', 'PRESEASON', 'REGULAR', 'PLAYOFF'] as const;
/** A cast role: `A`, `B`, … */
const Role = z.string().regex(/^[A-Z]$/);
const Id = z.string().regex(/^[a-z][a-z0-9_]*$/);
const Flag = z.string().regex(/^[a-z][a-z0-9_]*$/);
/** The size of an effect: the amounts are in `relationship.json`. */
const Size = z.enum(['S', 'M', 'L']);

/** A cast member: a fixed character, or anyone of the user's club who fits. */
const CastSchema = z.union([
  z.strictObject({ role: Role, char: Id }),
  z.strictObject({
    role: Role,
    where: z.strictObject({
      positions: z.array(PositionSchema).min(1).optional(),
      personalities: z.array(z.enum(PERSONALITIES)).min(1).optional(),
      /** Unique characters only (true), generated players only (false), or either (absent). */
      unique: z.boolean().optional(),
      /** At least this affinity level with the GM. */
      minLevel: z.number().int().min(1).max(5).optional(),
      /**
       * The one closest to the GM (T7-23): the GM's partner if one fits (several: the most
       * affectionate of them), else the highest affinity level; ties drawn.
       */
      closest: z.literal(true).optional(),
    }),
  }),
]);

export const EffectSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('AFFINITY'), role: Role, size: Size }),
  /** The cast member's morale, or the whole club's (`role` absent). */
  z.strictObject({ type: z.literal('MORALE'), role: Role.optional(), size: Size }),
  /** A knack level (docs/02 §11.10, T6-11) for the cast member's chosen ability (else her nearest epiphany). */
  z.strictObject({ type: z.literal('KNACK'), role: Role, levels: z.number().int().min(1).max(2) }),
  /** An event outfit given to a cast member (`costumes.json`, unlock EVENT; docs/02 §11.3, T6-15). */
  z.strictObject({
    type: z.literal('COSTUME'),
    role: Role,
    outfit: z.string().regex(/^EVENT_\d+$/),
  }),
  /** A story flag, the cast member's (`role`) or the save's. */
  z.strictObject({ type: z.literal('FLAG'), flag: Flag, role: Role.optional() }),
  /** The cast member and the GM start dating (docs/02 §11.5, T7-17): the day is kept for the anniversaries. */
  z.strictObject({ type: z.literal('DATING'), role: Role }),
]);
export type EventEffect = z.infer<typeof EffectSchema>;

/** A line: the speaker (a cast role, the GM or the narration), the text, the face. */
export const SceneSchema = z.strictObject({
  speaker: z.union([Role, z.literal('GM'), z.literal('NARRATION')]),
  textJa: z.string().min(1),
  expression: z.enum(EVENT_EXPRESSIONS).optional(),
  location: z.enum(EVENT_LOCATIONS).optional(),
});

export const ChoiceSchema = z.strictObject({
  id: Id,
  textJa: z.string().min(1),
  /** Leads to an intimate turn: the event must also offer a choice that declines (docs/02 §11.5). */
  intimate: z.boolean().optional(),
  /** Declines; never penalised. */
  decline: z.boolean().optional(),
  /** The character herself says no below this affinity level (her own will, §11.5). */
  acceptLevel: z.number().int().min(1).max(5).optional(),
  effects: z.array(EffectSchema).default([]),
  /** What follows the choice. */
  reply: z.array(SceneSchema).default([]),
  /** What she says when she says no (with `acceptLevel`). */
  refusal: z.array(SceneSchema).optional(),
});

/** A reply to a message (T15-04): one of three; exactly one means what fits (scored objectively). */
export const MessageReplySchema = z.strictObject({
  textFr: z.string().min(1),
  textJa: z.string().min(1),
  right: z.literal(true).optional(),
  /** What she sends back (a cute one for a reply that does not fit). */
  reactionJa: z.string().min(1),
});

/**
 * A message during a learning session (T15-04, docs/02 §10.12 の3): one or two French sentences
 * from cast role A, the translation shown after the reply. An invite puts a promise in the save on
 * a right reply: an outing to a date spot or a visit to an intimate spot.
 */
export const MessageSchema = z.strictObject({
  textFr: z.string().min(1),
  textJa: z.string().min(1),
  replies: z.array(MessageReplySchema).length(3),
  invite: z
    .union([z.strictObject({ kind: z.literal('OUTING'), spot: z.string().min(1) }), z.strictObject({ kind: z.literal('VENUE'), venue: z.string().min(1) })])
    .optional(),
  /**
   * The deck words it uses (T15-05): `lemma`, or `lemma:form` when the text has another form
   * (`aller:va`). The lint finds each in a deck and the form in the message or a reply.
   */
  words: z.array(z.string().regex(/^[^:\s][^:]*(:[^:\s][^:]*)?$/)).min(2).max(5),
});
export type EventMessage = z.infer<typeof MessageSchema>;

export const EventSchema = z.strictObject({
  id: Id,
  kind: z.enum(EVENT_KINDS),
  trigger: z.enum(EVENT_TRIGGERS),
  /** The title in the recollection. */
  titleJa: z.string().min(1),
  when: z
    .strictObject({
      phases: z.array(z.enum(PHASES)).min(1).optional(),
      dayKinds: z.array(z.enum(DAY_KINDS)).min(1).optional(),
      slots: z
        .array(z.enum(['DAY', 'NIGHT']))
        .min(1)
        .optional(),
      months: z.array(z.number().int().min(1).max(12)).min(1).optional(),
      weekdays: z.array(z.number().int().min(0).max(6)).min(1).optional(),
      locations: z.array(z.enum(EVENT_LOCATIONS)).min(1).optional(),
      weather: z
        .array(z.enum(['clear', 'rain', 'snow', 'fog']))
        .min(1)
        .optional(),
      /** On the birthday of cast role A. */
      birthdayOf: Role.optional(),
      /** On a yearly anniversary of the day the GM and this role started dating (T7-17). */
      anniversaryOf: Role.optional(),
      /** The user's club plays a playoff game of this round in the turn (PO1–PO4; T7-23). */
      playoffRound: z.array(z.enum(['WILD_CARD', 'DIVISIONAL', 'CONFERENCE', 'BOWL'])).min(1).optional(),
      /** The result of the user's most recent match (T6-19). */
      result: z
        .array(z.enum(['W', 'L', 'T']))
        .min(1)
        .optional(),
    })
    .default({}),
  cast: z.array(CastSchema).default([]),
  requires: z
    .strictObject({
      flags: z.array(Flag).default([]),
      notFlags: z.array(Flag).default([]),
      /** Events read before this one. */
      after: z.array(Id).default([]),
      /** At least this affinity level, by cast role. */
      level: z.record(Role, z.number().int().min(1).max(5)).default({}),
      /** Dating the GM or not, by cast role (T7-17): lovers' events need DATING. */
      relation: z.record(Role, z.enum(['DATING', 'NOT_DATING'])).default({}),
      /**
       * With the partners setting (T7-17): OPEN when the GM may start dating someone new (several
       * allowed, or nobody yet: a confession); TAKEN when only one is allowed and the GM dates
       * someone (the friendship version that takes a confession's place).
       */
      dating: z.enum(['OPEN', 'TAKEN']).optional(),
    })
    .default({ flags: [], notFlags: [], after: [], level: {}, relation: {} }),
  /** The settings it needs (docs/02 §14.1): it never happens above the player's. */
  fanService: z.number().int().min(0).max(3).default(0),
  romance: z.number().int().min(0).max(2).default(0),
  repeatable: z.boolean().default(false),
  /** Days before it can happen again (repeatable ones). */
  cooldownDays: z.number().int().min(0).default(0),
  weight: z.number().positive().default(1),
  /** The lines (at least one, but none for a LEARNING message: checked by the lint). */
  scenes: z.array(SceneSchema).default([]),
  /** A LEARNING event's message (T15-04). */
  message: MessageSchema.optional(),
  choices: z.array(ChoiceSchema).default([]),
  /** The effects when there is no choice (or before the choice's). */
  effects: z.array(EffectSchema).default([]),
  /**
   * A key intimate scene (T7-17): its picture's prompt, made like a memorial's (docs/11 §5.3), is
   * kept in the memorial list once played. English, within the fan-service tier of the event.
   */
  art: z
    .strictObject({ scene: z.string().min(1), place: z.string().min(1), time: z.string().min(1) })
    .optional(),
});
export type EventDef = z.infer<typeof EventSchema>;
export type EventChoice = z.infer<typeof ChoiceSchema>;
export type EventScene = z.infer<typeof SceneSchema>;

/** A file of events (`content/events/<id>.json`). */
export const EventPackSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9_-]*$/),
  events: z.array(EventSchema).min(1),
});
export type EventPack = z.infer<typeof EventPackSchema>;

/** The relationship layer's amounts (docs/02 §11.4, §11.8, T6-09). */
export const RelationshipSchema = z.strictObject({
  version: z.string(),
  /** Affinity points to reach Lv2…Lv5 (Lv1 from 0). */
  levels: z.array(z.number().int().positive()).length(4),
  /** Affinity points by effect size. */
  affinity: z.strictObject({ S: z.number().int(), M: z.number().int(), L: z.number().int() }),
  /**
   * Topics an action uses (ADR-021, docs/02 §10.12 の1, T15-02, 【仮決定】): a talk, a session, an
   * outing, an intimate spot's invitation accepted. A promise (T15-04) takes none.
   */
  topicCosts: z.strictObject({ TALK: z.number().int().min(0), COACHING: z.number().int().min(0), OUTING: z.number().int().min(0), VENUE: z.number().int().min(0) }),
  /**
   * Locked scenes and letters (T15-03, docs/02 §10.12 の2): the answers that open one, the letters
   * kept (the oldest goes), and a letter's morale factor (its affinity and knacks are a step smaller).
   */
  letters: z.strictObject({ answers: z.number().int().min(1), max: z.number().int().min(1), moraleFactor: z.number().min(0).max(1) }),
  /** Her first line on a topic of a genre she likes (T15-08, docs/02 §10.12 の6: 「話が合う」). */
  liked: z.strictObject({ lines: z.array(z.string().min(1)).min(1) }),
  /**
   * Messages while studying (T15-04, docs/02 §10.12 の3): the affinity of a reply that fits and of
   * one that does not, the days a promise keeps, the learning partner's weight as a sender.
   */
  messages: z.strictObject({ right: Size, wrong: Size, promiseDays: z.number().int().min(1), partnerWeight: z.number().min(1) }),
  /** A talk or a session without an event still gives this much. */
  talkBase: z.number().int().min(0),
  /**
   * The short talk without topics (T19-04, ADR-025 B, docs/02 §17.2, 【仮決定】): how many an
   * in-game day, and its affinity as a part of a talk on a topic (a talk's `talkBase`, an event's
   * affinity a size smaller). No story or route chapter starts in it.
   */
  shortTalk: z.strictObject({ perDay: z.number().int().min(0), affinityFactor: z.number().min(0).max(1) }),
  /**
   * The home's recommendation (T18-03, docs/02 §17.1): a level-up is near within `nearLevelUp`
   * affinity points; the squad's mean fatigue from `restFatigue` asks for rest.
   */
  recommend: z.strictObject({ nearLevelUp: z.number().int().min(1), restFatigue: z.number().int().min(0).max(100) }),
  coachingBase: z.number().int().min(0),
  /** Morale points by effect size (morale is 0–100). */
  morale: z.strictObject({ S: z.number(), M: z.number(), L: z.number() }),
  /** The chance that an event starts on its own as a slot begins (in season, off-season). */
  autoChance: z.strictObject({
    season: z.number().min(0).max(1),
    offseason: z.number().min(0).max(1),
    /** The night of the user's game (the post-game moment, T6-20). */
    gameNight: z.number().min(0).max(1),
  }),
  /** The chance that a talk or a session finds an event (else the plain one). */
  actionEventChance: z.number().min(0).max(1),
  /**
   * The lead character (ADR-011, T7-11): her weight in the stage draw (the others' is 1), the event
   * that opens a new game with her, and her place on the stage until the GM's first talk.
   */
  lead: z.strictObject({
    character: z.string().min(1),
    stageWeight: z.number().positive(),
    openingEvent: z.string().min(1),
  }),
  /**
   * The stage draw's weight for a main character whose next story chapter a talk could start now
   * (T7-16): a multiplier on her weight, so that among fifteen her story is not buried.
   */
  storyStageWeight: z.number().min(1),
  /**
   * T19-06 (T15-11, docs/02 §17.3): a main behind in her story stands on the stage more — her weight
   * × (1 + this × the chapters she has seen fewer than the cast's mean). 0 turns it off.
   */
  storyBehindWeight: z.number().min(0).max(2).default(0),
  /**
   * Other main characters' weights in the stage draw (T7-25: Sunny, the defense's face, after the
   * lead); the rest weigh 1.
   */
  stageWeights: z.record(z.string(), z.number().positive()).default({}),
  /** The settings of a new game until the player chooses (docs/02 §14.1, T6-12). */
  defaults: z.strictObject({
    fanService: z.number().int().min(0).max(3),
    romance: z.number().int().min(0).max(2),
    /** Whom the GM may date at once (T7-17): one, or several. */
    partners: z.enum(['ONE', 'MANY']).default('MANY'),
  }),
  /** With the character layer shown at its least (docs/02 §14.1): the only kinds of events that happen. */
  minimalKinds: z.array(z.enum(EVENT_KINDS)).min(1),
  /**
   * The learning partner (docs/02 §10.8, T6-14): the affinity of a session with her (once a game
   * day), and what she says on the learning screen and in her own events (`{word}`, `{meaning}`,
   * `{example}`, `{exampleJa}` from a word the user has learned).
   */
  partner: z.strictObject({
    points: z.number().int().min(0),
    lines: z.strictObject({
      GREET: z.array(z.string().min(1)).min(1),
      DONE: z.array(z.string().min(1)).min(1),
      EXAMPLE: z.array(z.string().min(1)).min(1),
      EVENT: z.array(z.string().min(1)).min(1),
    }),
  }),
});
export type Relationship = z.infer<typeof RelationshipSchema>;

/** The tastes an outing's spot appeals to (docs/02 §11.9). */
export const SPOT_TAGS = [
  'quiet',
  'lively',
  'food',
  'art',
  'nature',
  'night',
  'active',
  'style',
] as const;
const DATE_REACTIONS = ['GREAT', 'GOOD', 'OK', 'BAD'] as const;
const DateLine = z.strictObject({
  textJa: z.string().min(1),
  expression: z.enum(EVENT_EXPRESSIONS).optional(),
});

/** The outings (`dates.json`, docs/02 §11.9, T6-10): the spots, the tastes by personality, the rules and the lines. */
export const DatesSchema = z.strictObject({
  version: z.string(),
  spots: z
    .array(
      z.strictObject({
        id: Id,
        nameJa: z.string().min(1),
        /** Where it is (ADR-020: the Paris place), one line under the name. */
        descJa: z.string().min(1).optional(),
        location: z.enum(EVENT_LOCATIONS),
        tags: z.array(z.enum(SPOT_TAGS)).min(1),
      }),
    )
    .min(1),
  /** How much a personality likes a taste (summed over the spot's tags). */
  tastes: z.record(z.enum(PERSONALITIES), z.partialRecord(z.enum(SPOT_TAGS), z.number())),
  rules: z.strictObject({
    /** The chance she says yes at Lv1, the more a level, the less on a spot she dislikes. */
    acceptBase: z.number().min(0).max(1),
    acceptPerLevel: z.number().min(0).max(1),
    acceptDislike: z.number().min(0).max(1),
    /** The score: the tastes, a spot she likes (her profile), one she dislikes, the level, the luck (±). */
    likeBonus: z.number(),
    dislikePenalty: z.number(),
    levelBonus: z.number(),
    luck: z.number().min(0),
    /** The least score of each reaction (GREAT > GOOD > OK; below OK, BAD). */
    great: z.number(),
    good: z.number(),
    ok: z.number(),
  }),
  /** The affinity a reaction gives (an effect size; BAD none). */
  affinity: z.strictObject({ GREAT: Size, GOOD: Size, OK: Size }),
  /** What she says (`{spot}` = the spot's name): a yes by reaction, and a no. */
  lines: z.strictObject({
    GREAT: z.array(DateLine).min(1),
    GOOD: z.array(DateLine).min(1),
    OK: z.array(DateLine).min(1),
    BAD: z.array(DateLine).min(1),
    REFUSE: z.array(DateLine).min(1),
  }),
});
export type Dates = z.infer<typeof DatesSchema>;

/** The milestones that make a memorial picture (docs/02 §11.11). */
export const MEMORIAL_KINDS = [
  'FIRST_WIN',
  'FIRST_PLAYOFF',
  'BOWL',
  'AWARD',
  'RECORD',
  'BOND5',
  'FINALE',
  'RETIRE',
  'HOF',
  'CONFESSION',
  'DATING_1Y',
  'EVENT',
  'GOAL',
  'CHAPTER',
] as const;
export type MemorialKind = (typeof MEMORIAL_KINDS)[number];

/**
 * The memorial prompts (`memorial_prompts.json`, docs/11 §5.3, T6-13), in English: the style block
 * (the user may replace it), the line of each character (the variables of `promptVars`), the
 * team's colours, the adult statement, the freedom left to the artist, and each milestone's scene.
 */
export const MemorialPromptsSchema = z.strictObject({
  version: z.string(),
  style: z.string().min(1),
  character: z.string().min(1),
  /** A unique character's line (T7-11): `{look}` is her looks in English (`looks.en`). */
  characterLook: z.string().min(1),
  /** When nobody is cast (a team milestone). */
  team: z.string().min(1),
  colors: z.string().min(1),
  adults: z.string().min(1),
  freedom: z.string().min(1),
  kinds: z.record(
    z.enum(MEMORIAL_KINDS),
    z.strictObject({ scene: z.string().min(1), place: z.string().min(1), time: z.string().min(1) }),
  ),
  /** `{detail}` of an award or a record, by its code (others are written as they are). */
  details: z.record(z.string(), z.string()),
});
export type MemorialPrompts = z.infer<typeof MemorialPromptsSchema>;
export type DateReaction = (typeof DATE_REACTIONS)[number];

/**
 * The outfits (`costumes.json`, docs/02 §11.3, T6-15): the MAIN variants (docs/11 §3.2) a player
 * may wear, and how each is unlocked: from the start, an affinity level, a win in the Étoile Bowl,
 * an event, or étoiles (the learning wallet's overflow). A seasonal one is worn in its months.
 */
export const CostumesSchema = z.strictObject({
  version: z.string(),
  outfits: z
    .array(
      z.strictObject({
        id: z
          .string()
          .regex(
            /^(UNIFORM_HOME|UNIFORM_AWAY|PRACTICE|CASUAL|FREE_\d+|SEASON_[A-Z0-9]+|EVENT_\d+)$/,
          ),
        nameJa: z.string().min(1),
        unlock: z.discriminatedUnion('type', [
          z.strictObject({ type: z.literal('BASE') }),
          z.strictObject({ type: z.literal('LEVEL'), level: z.number().int().min(2).max(5) }),
          z.strictObject({ type: z.literal('CHAMPION') }),
          z.strictObject({ type: z.literal('EVENT') }),
          z.strictObject({ type: z.literal('ETOILE'), cost: z.number().int().positive() }),
        ]),
        months: z.array(z.number().int().min(1).max(12)).min(1).optional(),
      }),
    )
    .min(1),
  /** The player's popularity a new outfit gives (docs/02 §11.3). */
  popularity: z.number().int().min(0),
});
export type Costumes = z.infer<typeof CostumesSchema>;
