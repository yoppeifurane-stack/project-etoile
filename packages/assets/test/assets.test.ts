import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseName, allKeys, bgCandidates, bgmCandidates, resolveBg, resolveBgm, resolveOne,
  newResolveState, markFailed, expand, sceneAssets, EMPTY_MANIFEST, sceneNeeds, allNeeds, promptFor,
  type Prompts,
  type Manifest, type Vocabulary, type Scenes, type ManifestEntry,
} from '../src/index.ts';

const root = new URL('../../../content/assets/', import.meta.url);
const v = JSON.parse(readFileSync(new URL('vocabulary.json', root), 'utf8')) as Vocabulary;
const scenes = JSON.parse(readFileSync(new URL('scenes.json', root), 'utf8')) as Scenes;
const e = (file: string): ManifestEntry => ({ file, bytes: 1 });

test('names: places with underscores are read by the longest word', () => {
  const p = parseName('bg', 'practice_field_day.png', v);
  assert.ok(p.ok);
  assert.deepEqual(p.parts, { location: 'practice_field', time: 'day', weather: '' });
  assert.equal(p.key, 'practice_field_day');
  assert.equal(p.index, 1);
  const q = parseName('bg', 'stadium_night_rain_2.JPG', v);
  assert.ok(q.ok);
  assert.equal(q.key, 'stadium_night_rain');
  assert.equal(q.index, 2);
  assert.equal(q.ext, 'jpg');
  const r = parseName('bg', 'night_view_evening_fog.webp', v);
  assert.ok(r.ok && r.parts.location === 'night_view' && r.parts.weather === 'fog');
});

test('names: music, jingles and effects', () => {
  const a = parseName('bgm', 'match_tense_2.wav', v);
  assert.ok(a.ok && a.key === 'match_tense' && a.index === 2 && a.parts.mood === 'tense');
  const b = parseName('bgm', 'credits.mp3', v);
  assert.ok(b.ok && b.parts.scene === 'credits' && b.parts.mood === '');
  assert.ok(parseName('jingle', 'touchdown.mp3', v).ok);
  const c = parseName('fx', 'touchdown_2.gif', v);
  assert.ok(c.ok && c.key === 'touchdown' && c.index === 2);
});

test('names: bad names give a reason and close names', () => {
  const a = parseName('bg', 'stadum_night.png', v);
  assert.ok(!a.ok);
  assert.equal(a.suggestions[0], 'stadium_night.png');
  const b = parseName('bg', 'Cafe Day.PNG', v);
  assert.ok(!b.ok);
  assert.equal(b.suggestions[0], 'cafe_day.png');
  const c = parseName('bg', 'cafe_noon.png', v);
  assert.ok(!c.ok && /time/.test(c.reason));
  const d = parseName('bg', 'cafe_day_sunny.png', v);
  assert.ok(!d.ok && /weather/.test(d.reason));
  const f = parseName('bgm', 'home_calm.txt', v);
  assert.ok(!f.ok && /extension/.test(f.reason) && f.suggestions[0] === 'home_calm.mp3');
  const g = parseName('jingle', 'touchdwn_2.mp3', v);
  assert.ok(!g.ok && g.suggestions[0] === 'touchdown_2.mp3');
  const h = parseName('bg', 'cafe_day_0.png', v);
  assert.ok(!h.ok && h.suggestions[0] === 'cafe_day.png');
});

test('names: every key of the vocabulary reads back as itself', () => {
  for (const kind of ['bg', 'bgm', 'jingle', 'fx'] as const) {
    const ext = kind === 'bg' ? 'png' : kind === 'fx' ? 'mp4' : 'mp3';
    for (const k of allKeys(kind, v)) {
      const p = parseName(kind, `${k}.${ext}`, v);
      assert.ok(p.ok, `${kind} ${k}`);
      assert.equal(p.key, k);
    }
  }
});

test('bg fallback: weather, then time (nearest first), then the near place, then the gradient', () => {
  assert.deepEqual(bgCandidates('cafe', 'evening', 'rain', v), [
    'cafe_evening_rain', 'cafe_evening', 'cafe_day', 'cafe_night',
    'city_evening_rain', 'city_evening', 'city_day', 'city_night',
  ]);
  assert.deepEqual(bgCandidates('cafe', 'night', 'clear', v).slice(0, 3), ['cafe_night', 'cafe_evening', 'cafe_day']);
  const m: Manifest = { ...EMPTY_MANIFEST, bg: { city_day: [e('bg/city_day.webp')], cafe_night: [e('bg/cafe_night.webp')] } };
  const s = newResolveState();
  assert.deepEqual(resolveBg(m, v, s, 'cafe', 'evening', 'rain'), { kind: 'asset', key: 'cafe_night', entry: e('bg/cafe_night.webp'), fit: 'cover' });
  markFailed(s, 'bg/cafe_night.webp');
  assert.equal(resolveBg(m, v, s, 'cafe', 'evening', 'rain').kind, 'asset');
  assert.equal((resolveBg(m, v, s, 'cafe', 'evening', 'rain') as { key: string }).key, 'city_day');
  assert.deepEqual(resolveBg(EMPTY_MANIFEST, v, s, 'cafe', 'day', 'clear'), { kind: 'gradient' });
});

test('names: `_wide` is the landscape background, after the number (AS-12)', () => {
  const a = parseName('bg', 'office_day_wide.png', v);
  assert.ok(a.ok);
  assert.deepEqual([a.key, a.index, a.wide, a.parts.location, a.parts.time], ['office_day', 1, true, 'office', 'day']);
  const b = parseName('bg', 'city_evening_rain_2_wide.jpg', v);
  assert.ok(b.ok);
  assert.deepEqual([b.key, b.index, b.wide, b.parts.weather], ['city_evening_rain', 2, true, 'rain']);
  const c = parseName('bg', 'practice_field_night.png', v);
  assert.ok(c.ok && !c.wide);
  // `_wide` before the number is not read; the suggestion puts it last.
  const d = parseName('bg', 'office_day_wide_2.png', v);
  assert.equal(d.ok, false);
  const s = parseName('bg', 'ofice_day_wide.png', v);
  assert.ok(!s.ok && s.suggestions[0] === 'office_day_wide.png', JSON.stringify(s));
  assert.equal(parseName('bgm', 'home_calm_wide.mp3', v).ok, false);
});

test('bg by the screen: portrait cover, else landscape cover; landscape wide cover, else portrait pillar (AS-12)', () => {
  const tall = { file: 'bg/office_day.webp', bytes: 1, width: 1707, height: 2560, orientation: 'portrait' as const };
  const wide = { file: 'bg/office_day_wide.webp', bytes: 1, width: 2560, height: 1440, orientation: 'landscape' as const };
  const both: Manifest = { ...EMPTY_MANIFEST, bg: { office_day: [tall, wide] } };
  const onlyTall: Manifest = { ...EMPTY_MANIFEST, bg: { office_day: [tall] } };
  const onlyWide: Manifest = { ...EMPTY_MANIFEST, bg: { office_day: [wide] } };
  const r = (m: Manifest, screen: 'portrait' | 'landscape') => resolveBg(m, v, newResolveState(), 'office', 'day', 'clear', screen);
  assert.deepEqual(r(both, 'portrait'), { kind: 'asset', key: 'office_day', entry: tall, fit: 'cover' });
  assert.deepEqual(r(both, 'landscape'), { kind: 'asset', key: 'office_day', entry: wide, fit: 'cover' });
  assert.deepEqual(r(onlyTall, 'landscape'), { kind: 'asset', key: 'office_day', entry: tall, fit: 'pillar' });
  assert.deepEqual(r(onlyWide, 'portrait'), { kind: 'asset', key: 'office_day', entry: wide, fit: 'cover' });
  // The shape is read from the size when the entry has none; the fallbacks are unchanged.
  const sized: Manifest = { ...EMPTY_MANIFEST, bg: { office_evening: [{ file: 'x', bytes: 1, width: 1024, height: 1536 }] } };
  assert.deepEqual(r(sized, 'landscape'), { kind: 'asset', key: 'office_evening', entry: sized.bg.office_evening![0], fit: 'pillar' });
  assert.deepEqual(r(EMPTY_MANIFEST, 'portrait'), { kind: 'gradient' });
});

test('alternates rotate per key, skipping failed files', () => {
  const m: Manifest = { ...EMPTY_MANIFEST, bg: { office_day: [e('a'), e('b'), e('c')] } };
  const s = newResolveState();
  const files = [1, 2, 3, 4].map(() => (resolveBg(m, v, s, 'office', 'day', 'clear') as { entry: ManifestEntry }).entry.file);
  assert.deepEqual(files, ['a', 'b', 'c', 'a']);
  markFailed(s, 'b');
  const next = [1, 2].map(() => (resolveBg(m, v, s, 'office', 'day', 'clear') as { entry: ManifestEntry }).entry.file);
  assert.deepEqual(next.sort(), ['a', 'c']);
});

test('bgm fallback: near moods, other moods, keep, silence', () => {
  assert.deepEqual(bgmCandidates('home', 'calm', v).slice(0, 4), ['home_calm', 'home_warm', 'home_night', 'home']);
  const m: Manifest = { ...EMPTY_MANIFEST, bgm: { home_night: [e('n')], home_tense: [e('t')] } };
  const s = newResolveState();
  assert.deepEqual(resolveBgm(m, v, s, 'home', 'calm', undefined), { kind: 'asset', key: 'home_night', entry: e('n') });
  assert.deepEqual(resolveBgm(m, v, s, 'home', 'calm', 'home_night'), { kind: 'keep' });
  assert.deepEqual(resolveBgm(m, v, s, 'home', 'bright', undefined).kind, 'asset');
  assert.deepEqual(resolveBgm(m, v, s, 'draft', 'calm', 'home_night'), { kind: 'keep' });
  assert.deepEqual(resolveBgm(m, v, s, 'draft', 'calm', undefined), { kind: 'silence' });
});

test('jingles and effects: the file or nothing', () => {
  const m: Manifest = { ...EMPTY_MANIFEST, jingle: { win: [e('w1'), e('w2')] } };
  const s = newResolveState();
  assert.equal(resolveOne(m.jingle, s, 'win', 'jingle')?.file, 'w1');
  assert.equal(resolveOne(m.jingle, s, 'win', 'jingle')?.file, 'w2');
  assert.equal(resolveOne(m.fx, s, 'win', 'fx'), undefined);
});

test('scenes: patterns expand from the context and the variables', () => {
  assert.equal(expand('{location}_{time}_{weather}', { location: 'cafe', time: 'day', weather: 'clear' }, scenes), 'cafe_day');
  assert.equal(expand('{location}_{time}_{weather}', { location: 'stadium', time: 'night', weather: 'rain' }, scenes), 'stadium_night_rain');
  assert.equal(expand('home_{timeMood}', { time: 'evening' }, scenes), 'home_warm');
  assert.deepEqual(sceneAssets('stage', { location: 'locker', time: 'night', weather: 'clear' }, scenes), { bg: 'locker_night', bgm: 'home_calm' });
  assert.deepEqual(sceneAssets('nope', {}, scenes), {});
  for (const k of scenes.first) {
    const kinds = (['bg', 'bgm', 'jingle', 'fx'] as const).filter((kind) => allKeys(kind, v).includes(k));
    assert.ok(kinds.length > 0, `first: ${k}`);
  }
});

test('needs: every scene name, the weather ones optional, first on top', () => {
  const prompts = JSON.parse(readFileSync(new URL('prompts.json', root), 'utf8')) as Prompts;
  const n = sceneNeeds(v, scenes);
  assert.ok(n.stage!.some((x) => x.kind === 'bg' && x.key === 'museum_evening' && !x.optional));
  assert.ok(n.stage!.some((x) => x.key === 'museum_evening_fog' && x.optional));
  assert.deepEqual(n['match.end']!.filter((x) => x.kind === 'jingle').map((x) => x.key), ['win', 'loss', 'tie']);
  assert.deepEqual(n.title!.filter((x) => x.kind === 'bgm').map((x) => x.key).sort(), ['title_bright', 'title_calm', 'title_warm']);
  const all = allNeeds(v, scenes);
  assert.deepEqual(all.slice(0, scenes.first.length).map((x) => x.key), [...scenes.first]);
  for (const x of all) assert.ok(promptFor(x.kind, x.key, v, prompts).length > 50, `${x.kind} ${x.key}`);
  assert.match(promptFor('bg', 'stadium_night_rain', v, prompts), /stadium.*at night.*rainy/);
  assert.equal(promptFor('bg', 'nowhere_day', v, prompts), '');
});

test('the six Paris streets (ADR-020, T14-04): their own art first, else the city', () => {
  for (const k of ['city_montmartre', 'city_marais', 'city_seine', 'city_saint_germain', 'city_champs', 'city_canal']) {
    assert.ok(v.bg.locations.includes(k), k);
    assert.deepEqual(bgCandidates(k, 'night', 'clear', v).slice(3, 4), ['city_night']);
  }
  const m: Manifest = { ...EMPTY_MANIFEST, bg: { city_evening: [e('bg/city_evening.webp')], city_seine_evening: [e('bg/city_seine_evening.webp')] } };
  assert.equal((resolveBg(m, v, newResolveState(), 'city_seine', 'evening', 'clear') as { key: string }).key, 'city_seine_evening');
  assert.equal((resolveBg(m, v, newResolveState(), 'city_canal', 'evening', 'clear') as { key: string }).key, 'city_evening');
});
