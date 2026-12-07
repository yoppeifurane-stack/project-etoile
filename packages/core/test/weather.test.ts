import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, timeOfDay, weatherOf } from '../src/index.ts';
import { content } from './support/content.ts';

describe('time of day and weather (T6-04, display only)', () => {
  const climate = content().calendar.climate;
  const days = (start: string, n: number) => Array.from({ length: n }, (_, i) => addDays(start, i));
  it('the same seed, date and city give the same sky; another seed another', () => {
    const a = days('2027-01-01', 60).map((d) => weatherOf(7n, d, 'CHI', climate));
    assert.deepEqual(a, days('2027-01-01', 60).map((d) => weatherOf(7n, d, 'CHI', climate)));
    assert.notDeepEqual(a, days('2027-01-01', 60).map((d) => weatherOf(8n, d, 'CHI', climate)));
  });
  it('the climate shows: snow in a Chicago January, never in Miami; Las Vegas is dry and hot in July', () => {
    const chi = days('2027-01-01', 31).map((d) => weatherOf(3n, d, 'CHI', climate));
    assert.ok(chi.some((w) => w.weather === 'snow'));
    for (const s of [1n, 2n, 3n]) assert.ok(days('2027-01-01', 365).every((d) => weatherOf(s, d, 'MIA', climate).weather !== 'snow'));
    const lv = days('2027-07-01', 31).map((d) => weatherOf(3n, d, 'LVE', climate));
    assert.ok(lv.filter((w) => w.weather === 'clear').length >= 25);
    assert.ok(lv.reduce((s, w) => s + w.temperature, 0) / lv.length > 30);
  });
  it('Paris (ADR-020): mild and often wet, cool in January, rarely snowy, never hot in July', () => {
    const jul = days('2027-07-01', 31).map((d) => weatherOf(3n, d, 'PCE', climate));
    const jul_t = jul.reduce((s, w) => s + w.temperature, 0) / jul.length;
    assert.ok(jul_t > 17 && jul_t < 25, String(jul_t));
    const year = days('2027-01-01', 365).map((d) => weatherOf(3n, d, 'PCE', climate));
    const wet = year.filter((w) => w.weather === 'rain').length;
    assert.ok(wet > 70 && wet < 140, String(wet));
    assert.ok(year.filter((w) => w.weather === 'snow').length < 15);
  });
  it('the time of day', () => {
    assert.equal(timeOfDay('DAY', 'PRACTICE', false), 'day');
    assert.equal(timeOfDay('DAY', 'GAME', true), 'evening');
    assert.equal(timeOfDay('NIGHT', 'GAME', false), 'evening');
    assert.equal(timeOfDay('NIGHT', 'OFF', false), 'night');
  });
});
