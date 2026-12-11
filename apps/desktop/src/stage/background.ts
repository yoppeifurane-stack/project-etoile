/**
 * The stage's background (docs/06 §4.0, T6-05): the picture the SceneDirector chose (docs/12 §6),
 * or, without one, a gradient of the place's colour by the time of day, tinted by the weather.
 * @see docs/06_ui_ux.md §4.0
 * @see docs/12_assets.md §6
 */
import type { SceneLocation, TimeOfDay, Weather } from '@etoile/core';

/** The place's colours (top, bottom) by day. */
const PLACE: Record<SceneLocation, readonly [string, string]> = {
  office: ['#c9d3df', '#7d8fa6'],
  locker: ['#9fb1c4', '#3e5168'],
  practice_field: ['#a9d6f5', '#5f9c4f'],
  stadium: ['#8fc4f0', '#2f6f3a'],
  gym: ['#d8d2c4', '#8a7d68'],
  cafeteria: ['#f1dcc0', '#b58a5c'],
  city: ['#b9cfe8', '#6b7790'],
  cafe: ['#efd9c2', '#8c5e3c'],
  hotel: ['#e6d7c3', '#7a6650'],
  airport: ['#cfe3f5', '#8297ab'],
  beach: ['#9fdcf7', '#f0d9a6'],
  camp: ['#b8dcef', '#6c9a5a'],
  // The outings' places (T6-10).
  cinema: ['#5a4a6e', '#1e1a2c'],
  aquarium: ['#7fd0e8', '#1f5f8a'],
  night_view: ['#3a4a7a', '#141a33'],
  shopping: ['#f3d6e4', '#a0708a'],
  amusement_park: ['#ffd9a0', '#d77a8c'],
  museum: ['#ece6da', '#9b8f7a'],
  bowling: ['#c9b8f0', '#5a4a8a'],
  food_stall: ['#ffcf8a', '#8a4a2a'],
  drive: ['#a8c8e8', '#5a6a7a'],
  // The romance's places (T7-17).
  night_drive: ['#2c3560', '#0e1226'],
  onsen: ['#e8dcc8', '#7a6a58'],
  night_pool: ['#3fa6c8', '#1a2a5a'],
  cruise: ['#9fd0f0', '#c89a6a'],
  festival: ['#ffb86a', '#5a2a4a'],
  apartment: ['#f0e2d0', '#8a7058'],
  // The intimate spots (ADR-018).
  sauna: ['#e0b88a', '#6a4a30'],
  pool: ['#9fe0f0', '#2a7aa0'],
  jacuzzi: ['#a0d8e8', '#3a5a7a'],
  massage: ['#f0dccc', '#8a6a5a'],
  spa: ['#e8e0d0', '#6a8a7a'],
};

/** How the time of day changes the light: an overlay. */
const TIME: Record<TimeOfDay, string> = {
  day: 'rgba(255,255,255,0)',
  evening: 'rgba(255,128,64,0.35)',
  night: 'rgba(10,16,40,0.62)',
};

const WEATHER: Record<Weather, string> = {
  clear: 'rgba(0,0,0,0)',
  rain: 'rgba(70,80,100,0.35)',
  snow: 'rgba(235,240,250,0.35)',
  fog: 'rgba(200,205,210,0.5)',
};

/** The team's dark ground under the home without a picture (T25-01): near black, tinged with the club's colour. */
const GROUND = ['#1a1430', '#0b0915'] as const;

/**
 * The CSS background of a scene. `ground: 'team'` (the home, T25-01): without a picture, the
 * team's dark ground instead of the place's pale gradient, so the white text keeps its contrast.
 * @see docs/06 §4.0 (T25-01 の6)
 */
export function sceneBackground(
  scene: { readonly location: SceneLocation; readonly time: TimeOfDay; readonly weather: Weather },
  picture?: string,
  teamColor?: string,
  fit: 'cover' | 'pillar' = 'cover',
  ground?: 'team',
): string {
  // A picture is drawn for its time and sky already: no tint over it. A portrait picture on a
  // landscape screen (AS-12) stands at full height in the middle; the backdrop fills the sides.
  if (picture) return fit === 'pillar' ? `url("${picture}") center / contain no-repeat` : `url("${picture}") center / cover`;
  const club = teamColor && /^#[0-9a-fA-F]{6}$/.test(teamColor) ? teamColor : undefined;
  if (ground === 'team') {
    const tinge = club ? `radial-gradient(120% 70% at 50% 0%, ${club}59, ${club}00 70%), linear-gradient(180deg, ${club}1f, ${club}40), ` : '';
    return `${tinge}linear-gradient(180deg, ${GROUND[0]}, ${GROUND[1]})`;
  }
  const tint = `linear-gradient(${TIME[scene.time]}, ${TIME[scene.time]}), linear-gradient(${WEATHER[scene.weather]}, ${WEATHER[scene.weather]})`;
  const [top, bottom] = PLACE[scene.location] ?? PLACE.city;
  // the last fallback (docs/12 §6): the place's gradient with the club's colour rising from below
  const team = club ? `linear-gradient(180deg, ${club}00 55%, ${club}66), ` : '';
  return `${tint}, ${team}linear-gradient(180deg, ${top}, ${bottom})`;
}
