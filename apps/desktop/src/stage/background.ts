/**
 * The stage's background (docs/06 §4.0, T6-05): asked by the scene key. Until the pictures come, a
 * gradient of the place's colour by the time of day, tinted by the weather. `registerBackground` is
 * the hook a picture is put in by.
 * @see docs/06_ui_ux.md §4.0
 */
import type { Location, TimeOfDay, Weather } from '@etoile/core';

/** The place's colours (top, bottom) by day. */
const PLACE: Record<Location, readonly [string, string]> = {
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

const pictures = new Map<string, string>();

/** Puts a picture in for a scene key (or a place, `<location>`, for every time and sky). */
export function registerBackground(key: string, url: string): void {
  pictures.set(key, url);
}

/** The CSS background of a scene. @see docs/06 §4.0 */
export function sceneBackground(scene: { readonly location: Location; readonly time: TimeOfDay; readonly weather: Weather; readonly key: string }): string {
  const tint = `linear-gradient(${TIME[scene.time]}, ${TIME[scene.time]}), linear-gradient(${WEATHER[scene.weather]}, ${WEATHER[scene.weather]})`;
  const picture = pictures.get(scene.key) ?? pictures.get(scene.location);
  if (picture) return `${tint}, url("${picture}") center / cover`;
  const [top, bottom] = PLACE[scene.location];
  return `${tint}, linear-gradient(180deg, ${top}, ${bottom})`;
}
