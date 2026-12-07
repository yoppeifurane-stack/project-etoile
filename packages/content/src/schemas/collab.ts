/**
 * Collab art materials (ADR-016, docs/02 §10.11, T12-08): the places and seasons, the scenes (an
 * SSR card draws a special one), the outfits by fan-service level 0–3, the friendly two-person
 * poses, the compositions and the pairing (who the partner is drawn with, the rarity, the recency).
 * Everything is looks only: nothing here touches the team's strength.
 * @see docs/02_gdd.md §10.11, docs/11_art_pipeline.md §11
 */
import { z } from 'zod';

const key = z.string().regex(/^[A-Z][A-Z0-9_]*$/);
export const COLLAB_RARITIES = ['R', 'SR', 'SSR'] as const;
export type CollabRarity = (typeof COLLAB_RARITIES)[number];
export const COLLAB_SEASONS = ['ANY', 'SPRING', 'SUMMER', 'AUTUMN', 'WINTER'] as const;
export const COLLAB_SETTINGS = ['STADIUM', 'TEAM_INDOOR', 'TOWN', 'WATER', 'HOME', 'GALA', 'STUDIO'] as const;
export type CollabSetting = (typeof COLLAB_SETTINGS)[number];
export const COLLAB_RELATIONS = ['FRIENDS', 'RIVALS', 'UNIT', 'ORIGIN'] as const;
export type CollabRelation = (typeof COLLAB_RELATIONS)[number];
const setting = z.enum(COLLAB_SETTINGS);

export const CollabPlacesSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  seasons: z.array(z.strictObject({ key: z.enum(COLLAB_SEASONS), ja: z.string(), en: z.string() })),
  places: z.array(z.strictObject({ key, ja: z.string().min(1), en: z.string().min(1), setting })).min(1),
});
export type CollabPlaces = z.infer<typeof CollabPlacesSchema>;

export const CollabSceneSchema = z.strictObject({
  key,
  titleJa: z.string().min(1),
  place: key,
  season: z.enum(COLLAB_SEASONS),
  /** A special scene: only an SSR card draws it (and an SSR card draws only these). */
  ssr: z.boolean().optional(),
  en: z.string().min(1),
});
export type CollabScene = z.infer<typeof CollabSceneSchema>;
export const CollabScenesSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  scenes: z.array(CollabSceneSchema).min(1),
});
export type CollabScenes = z.infer<typeof CollabScenesSchema>;

export const CollabCostumeSchema = z.strictObject({
  key,
  /** The fan-service level (docs/02 §14.1) from which the outfit may be drawn. */
  level: z.number().int().min(0).max(3),
  ja: z.string().min(1),
  en: z.string().min(1),
  /** How much it covers, written into the prompt (the fan-service level's coverage). */
  cover: z.string().min(1),
  settings: z.array(setting).min(1),
});
export type CollabCostume = z.infer<typeof CollabCostumeSchema>;
export const CollabCostumesSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  costumes: z.array(CollabCostumeSchema).min(1),
});
export type CollabCostumes = z.infer<typeof CollabCostumesSchema>;

export const CollabPoseSchema = z.strictObject({
  key,
  ja: z.string().min(1),
  en: z.string().min(1),
  settings: z.array(setting).min(1).optional(),
});
export type CollabPose = z.infer<typeof CollabPoseSchema>;
export const CollabPosesSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  poses: z.array(CollabPoseSchema).min(1),
});
export type CollabPoses = z.infer<typeof CollabPosesSchema>;

export const CollabFramingSchema = z.strictObject({
  key,
  ja: z.string().min(1),
  en: z.string().min(1),
  minRarity: z.enum(COLLAB_RARITIES),
});
export type CollabFraming = z.infer<typeof CollabFramingSchema>;
export const CollabFramingsSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  framings: z.array(CollabFramingSchema).min(1),
});
export type CollabFramings = z.infer<typeof CollabFramingsSchema>;

const positive = z.number().positive();
export const CollabPairingSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  /** Cards shown for one ticket. */
  proposals: z.number().int().min(1).max(5),
  /** The rarity's weights. */
  rarity: z.strictObject({ R: positive, SR: positive, SSR: positive }),
  /** A guest's weight: base × the factor of each relation she has with the partner. */
  weights: z.strictObject({ base: positive, FRIENDS: positive, RIVALS: positive, UNIT: positive, ORIGIN: positive }),
  /** The last `requests` requests: their pairs and scenes are drawn less. */
  recent: z.strictObject({ requests: z.number().int().min(0), pairFactor: z.number().min(0).max(1), sceneFactor: z.number().min(0).max(1) }),
  /** Regions counted as the same origin (besides the same region). */
  originGroups: z.array(z.array(z.string().min(2)).min(2)),
  /** Position → unit (UNIT: the same unit). */
  units: z.record(z.string(), z.string()),
  /** The authored relations (FRIENDS, RIVALS) between two main characters. */
  relations: z.array(z.strictObject({ a: z.string(), b: z.string(), kinds: z.array(z.enum(['FRIENDS', 'RIVALS'])).min(1) })),
});
export type CollabPairing = z.infer<typeof CollabPairingSchema>;
