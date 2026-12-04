/**
 * Time of day and weather (docs/02 §16.2, T6-04): for display only — the match engine never reads
 * them. The weather comes from the venue's climate (`content/calendar.json`) and the save's seed on
 * its own stream (`hash64(seed, 'weather', …)`), so the same save always has the same sky.
 * @see docs/02_gdd.md §16.2, docs/06_ui_ux.md §4.0
 */
import type { Calendar } from '@etoile/content';
import { hash64 } from '@etoile/engine';
import type { DayKind, DaySlot } from './days.ts';

export type TimeOfDay = 'day' | 'evening' | 'night';
export type Weather = 'clear' | 'rain' | 'snow' | 'fog';

/** A uniform number in [0, 1) from the seed and the parts. */
function unit(seed: bigint, ...parts: readonly (string | number)[]): number {
  return Number(hash64(seed, 'weather', ...parts) % 1000000n) / 1000000;
}

/**
 * The sky over a club's city on a date: rain or snow by the month's chances, else fog, else clear;
 * the temperature (°C, whole) around the month's mean.
 * @see docs/02 §16.2
 */
export function weatherOf(
  seed: bigint,
  date: string,
  club: string,
  climate: Calendar['climate'],
): { readonly weather: Weather; readonly temperature: number } {
  const zone = climate.zones[climate.clubs[club] ?? ''];
  if (!zone) return { weather: 'clear', temperature: 20 };
  const month = Number(date.slice(5, 7)) - 1;
  // A spread of about ±tempSd from the sum of three uniforms (no Math.log: deterministic everywhere).
  const spread = (unit(seed, date, club, 't1') + unit(seed, date, club, 't2') + unit(seed, date, club, 't3') - 1.5) * 2 * climate.tempSd;
  const temperature = Math.round(zone.temp[month]! + spread);
  const u = unit(seed, date, club, 'sky');
  const snow = temperature <= 2 ? zone.snow[month]! : 0;
  const weather: Weather =
    u < snow ? 'snow' : u < snow + zone.rain[month]! ? (temperature <= 0 ? 'snow' : 'rain') : u < snow + zone.rain[month]! + zone.fog ? 'fog' : 'clear';
  return { weather, temperature };
}

/**
 * The time of day the scene shows: the day slot is day (a Thursday- or Monday-night game day is
 * evening); the night slot is evening on a game day (after the game), else night.
 * @see docs/06 §4.0
 */
export function timeOfDay(slot: DaySlot, kind: DayKind, nightGame: boolean): TimeOfDay {
  if (slot === 'DAY') return kind === 'GAME' && nightGame ? 'evening' : 'day';
  return kind === 'GAME' || kind === 'PRESEASON_GAME' ? 'evening' : 'night';
}
