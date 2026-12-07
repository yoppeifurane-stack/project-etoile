/**
 * The stage's scene (docs/06 §4.0, docs/02 §16, T6-05): where the day takes place (one of the twelve
 * locations), the scene key the background and the sound are asked by, and who stands on the stage.
 * Pure; the draws use their own stream (`hash64(seed, 'stage', …)`), never the match's.
 * @see docs/06_ui_ux.md §4.0
 */
import { hash64 } from '@etoile/engine';
import type { DayKind, DaySlot } from '../week/days.ts';
import type { TimeOfDay, Weather } from '../week/weather.ts';

/** The twelve places of the stage (docs/02 §16, docs/06 §4.0). */
export const LOCATIONS = [
  'office',
  'locker',
  'practice_field',
  'stadium',
  'gym',
  'cafeteria',
  'city',
  'cafe',
  'hotel',
  'airport',
  'beach',
  'camp',
] as const;
export type Location = (typeof LOCATIONS)[number];
/** The places only an outing goes to (docs/02 §11.9, T6-10): a scene, never a day's draw. */
export const DATE_LOCATIONS = ['cinema', 'aquarium', 'night_view', 'shopping', 'amusement_park', 'museum', 'bowling', 'food_stall', 'drive', 'night_drive', 'onsen', 'night_pool', 'cruise', 'festival', 'apartment', 'sauna', 'pool', 'jacuzzi', 'massage', 'spa'] as const;
/** Every place a scene can be in. */
export const SCENE_LOCATIONS = [...LOCATIONS, ...DATE_LOCATIONS] as const;
export type SceneLocation = (typeof SCENE_LOCATIONS)[number];

const unit = (seed: bigint, ...parts: readonly (string | number)[]) => Number(hash64(seed, 'stage', ...parts) % 1000000n) / 1000000;
const pick = <T>(xs: readonly T[], u: number): T => xs[Math.min(xs.length - 1, Math.floor(u * xs.length))]!;

/**
 * Where the day takes place: the practice field (the camp at O8), the stadium on a game day, the
 * airport and the hotel on an away trip, the gym on a recovery day; a day off in the city, a café or
 * (in summer) the beach; a night in the city, a café, the cafeteria or the office.
 * @see docs/06 §4.0
 */
export function stageLocation(o: {
  readonly seed: bigint;
  readonly date: string;
  readonly slot: DaySlot;
  readonly kind: DayKind;
  readonly turnCode: string;
  readonly away: boolean;
}): Location {
  const u = unit(o.seed, 'place', o.date, o.slot);
  const summer = o.date.slice(5, 7) >= '06' && o.date.slice(5, 7) <= '09';
  if (o.slot === 'DAY') {
    switch (o.kind) {
      case 'PRACTICE':
        return o.turnCode === 'O8' ? 'camp' : u < 0.8 ? 'practice_field' : 'locker';
      case 'GAME':
      case 'PRESEASON_GAME':
        return 'stadium';
      case 'TRAVEL':
        return o.away ? 'airport' : 'locker';
      case 'RECOVERY':
        return u < 0.6 ? 'gym' : 'locker';
      case 'OFF':
        return pick(summer ? (['city', 'cafe', 'beach'] as const) : (['city', 'cafe', 'office'] as const), u);
    }
  }
  if (o.away && (o.kind === 'TRAVEL' || o.kind === 'GAME' || o.kind === 'PRESEASON_GAME')) return 'hotel';
  if (o.kind === 'GAME' || o.kind === 'PRESEASON_GAME') return 'locker';
  if (o.turnCode === 'O8') return u < 0.5 ? 'camp' : 'cafeteria';
  return pick(['city', 'cafe', 'cafeteria', 'office'] as const, u);
}

/** The scene key the background and the sound are asked by (`<location>.<time>.<weather>`). @see docs/06 §4.0 */
export function sceneKey(location: Location, time: TimeOfDay, weather: Weather): string {
  return `${location}.${time}.${weather}`;
}

/**
 * Who stands on the stage (docs/06 §4.0): ① the day's event cast, ② a milestone's character, ③ a
 * draw among the main characters on the roster, weighted, not the one of the slot before when
 * another can come. `candidates` are character ids with their weights.
 */
export function stageCharacter(o: {
  readonly seed: bigint;
  readonly date: string;
  readonly slot: DaySlot;
  readonly previous: { readonly date: string; readonly slot: DaySlot };
  readonly cast?: string | undefined;
  readonly milestone?: string | undefined;
  readonly candidates: readonly { readonly id: string; readonly weight: number }[];
}): string | undefined {
  if (o.cast) return o.cast;
  if (o.milestone) return o.milestone;
  const draw = (date: string, slot: DaySlot, not?: string) => {
    const pool = [...o.candidates].filter((c) => c.weight > 0 && c.id !== not).sort((a, b) => (a.id < b.id ? -1 : 1));
    const total = pool.reduce((s, c) => s + c.weight, 0);
    if (total <= 0) return undefined;
    let u = unit(o.seed, 'who', date, slot) * total;
    for (const c of pool) {
      if (u < c.weight) return c.id;
      u -= c.weight;
    }
    return pool.at(-1)!.id;
  };
  const before = draw(o.previous.date, o.previous.slot);
  return draw(o.date, o.slot, o.candidates.length > 1 ? before : undefined) ?? before;
}
