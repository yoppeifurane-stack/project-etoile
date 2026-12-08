import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  resolveBg, resolveBgm, resolveOne, newResolveState, markFailed, withUserAssets, hasUser, hasApp, EMPTY_MANIFEST,
  type Manifest, type ManifestEntry, type UserAssetRow, type Vocabulary,
} from '../src/index.ts';

const v = JSON.parse(readFileSync(new URL('../../../content/assets/vocabulary.json', import.meta.url), 'utf8')) as Vocabulary;
const url = (hash: string, variant: string) => `etoile-art://${hash}/${variant}`;
const row = (kind: UserAssetRow['kind'], key: string, number: number, hash: string, more: Partial<UserAssetRow> = {}): UserAssetRow => ({
  kind, key, number, hash, ext: kind === 'bg' ? 'webp' : 'mp3', bytes: 10, poster: false, addedAt: '2027-01-01', ...more,
});
const tall = (hash: string, key = 'office_day', n = 1) => row('bg', key, n, hash, { width: 1707, height: 2560, orientation: 'portrait' });
const wide = (hash: string, key = 'office_day', n = 1) => row('bg', key, n, hash, { width: 2560, height: 1440, orientation: 'landscape' });
const app: Manifest = {
  ...EMPTY_MANIFEST,
  bg: {
    office_day: [{ file: 'bg/office_day.webp', bytes: 1, orientation: 'portrait' }, { file: 'bg/office_day_wide.webp', bytes: 1, orientation: 'landscape' }],
    office_evening: [{ file: 'bg/office_evening.webp', bytes: 1, orientation: 'portrait' }],
  },
  bgm: { home_calm: [{ file: 'bgm/home_calm.mp3', bytes: 1 }] },
  jingle: { win: [{ file: 'jingle/win.mp3', bytes: 1 }] },
};
const file = (r: ReturnType<typeof resolveBg>) => (r.kind === 'asset' ? r.entry.file : 'gradient');

test('joined manifest: a key lists its imported entries first, by number; the app manifest is kept', () => {
  const m = withUserAssets(app, [tall('bb', 'office_day', 2), tall('aa', 'office_day', 1), row('bg', 'cafe_day', 1, 'cc')], url);
  assert.deepEqual(m.bg.office_day!.map((x) => x.file), ['etoile-art://aa/asset', 'etoile-art://bb/asset', 'bg/office_day.webp', 'bg/office_day_wide.webp']);
  assert.equal(m.bg.office_day![0]!.thumb, 'etoile-art://aa/asset-thumb');
  assert.equal(m.bg.office_day![0]!.source, 'user');
  assert.equal(app.bg.office_day!.length, 2);
  assert.ok(hasUser(m, 'bg', 'cafe_day') && !hasApp(m, 'bg', 'cafe_day'));
  assert.ok(hasApp(m, 'bg', 'office_evening') && !hasUser(m, 'bg', 'office_evening'));
  assert.equal(withUserAssets(app, [], url), app);
});

test('imported backgrounds come before the app ones, in either shape, and rotate (AS-13)', () => {
  const m = withUserAssets(app, [tall('aa'), tall('bb', 'office_day', 2)], url);
  const s = newResolveState();
  const portrait = [1, 2, 3].map(() => file(resolveBg(m, v, s, 'office', 'day', 'clear', 'portrait')));
  assert.deepEqual(portrait, ['etoile-art://aa/asset', 'etoile-art://bb/asset', 'etoile-art://aa/asset']);
  // A landscape screen: the imported portrait at full height before the app's wide picture.
  const r = resolveBg(m, v, newResolveState(), 'office', 'day', 'clear', 'landscape');
  assert.deepEqual(r.kind === 'asset' && [r.entry.file, r.fit], ['etoile-art://aa/asset', 'pillar']);
  // An imported wide one is used as cover on the landscape screen, and on a portrait one when it is the only import.
  const w = withUserAssets(app, [wide('ww')], url);
  const rw = resolveBg(w, v, newResolveState(), 'office', 'day', 'clear', 'landscape');
  assert.deepEqual(rw.kind === 'asset' && [rw.entry.file, rw.fit], ['etoile-art://ww/asset', 'cover']);
  assert.equal(file(resolveBg(w, v, newResolveState(), 'office', 'day', 'clear', 'portrait')), 'etoile-art://ww/asset');
});

test('the fallbacks run over both: an import under a later key does not beat an app file of an earlier key', () => {
  // Rain: the imported office_day_rain first; without it, office_day (the app's).
  const m = withUserAssets(app, [tall('rr', 'office_day_rain'), tall('ee', 'office_night')], url);
  assert.equal(file(resolveBg(m, v, newResolveState(), 'office', 'day', 'rain', 'portrait')), 'etoile-art://rr/asset');
  assert.equal(file(resolveBg(m, v, newResolveState(), 'office', 'day', 'clear', 'portrait')), 'bg/office_day.webp');
  // Night: the imported office_night, though the app has evening and day.
  assert.equal(file(resolveBg(m, v, newResolveState(), 'office', 'night', 'clear', 'portrait')), 'etoile-art://ee/asset');
  // A place with only an import at another time of day: that import (the near-time fallback).
  const c = withUserAssets(EMPTY_MANIFEST, [tall('cc', 'cafe_evening')], url);
  assert.equal(file(resolveBg(c, v, newResolveState(), 'cafe', 'day', 'clear', 'portrait')), 'etoile-art://cc/asset');
});

test('removed or unreadable imports give the app file back', () => {
  const s = newResolveState();
  const m = withUserAssets(app, [tall('aa')], url);
  markFailed(s, 'etoile-art://aa/asset');
  assert.equal(file(resolveBg(m, v, s, 'office', 'day', 'clear', 'portrait')), 'bg/office_day.webp');
  // Taken off (back to the standard): the rows are gone, the app's file is used.
  assert.equal(file(resolveBg(withUserAssets(app, [], url), v, newResolveState(), 'office', 'day', 'clear', 'portrait')), 'bg/office_day.webp');
});

test('music, jingles and effects: imported first, then the app file', () => {
  const m = withUserAssets(app, [row('bgm', 'home_calm', 1, 'm1', { seconds: 90 }), row('jingle', 'win', 1, 'j1'), row('fx', 'win', 1, 'f1', { ext: 'mp4', poster: true })], url);
  const s = newResolveState();
  const b = resolveBgm(m, v, s, 'home', 'calm', undefined);
  assert.deepEqual(b.kind === 'asset' && [b.entry.file, b.entry.seconds], ['etoile-art://m1/asset', 90]);
  assert.equal(resolveOne(m.jingle, s, 'win', 'jingle')?.file, 'etoile-art://j1/asset');
  assert.equal(resolveOne(m.jingle, s, 'win', 'jingle')?.file, 'etoile-art://j1/asset');
  const fx = resolveOne(m.fx, s, 'win', 'fx') as ManifestEntry;
  assert.deepEqual([fx.file, fx.poster], ['etoile-art://f1/asset', 'etoile-art://f1/asset-poster']);
  markFailed(s, 'etoile-art://j1/asset');
  assert.equal(resolveOne(m.jingle, s, 'win', 'jingle')?.file, 'jingle/win.mp3');
});

test('sounds and videos are told by their first bytes', async () => {
  const { sniffMedia } = await import('../src/index.ts');
  const bytes = (head: string, pad = 12) => new Uint8Array([...head].map((c) => c.charCodeAt(0)).concat(Array(pad).fill(0)));
  assert.equal(sniffMedia(bytes('ID3\x03')), 'mp3');
  assert.equal(sniffMedia(bytes('RIFF\0\0\0\0WAVE')), 'wav');
  assert.equal(sniffMedia(bytes('\0\0\0\x18ftypM4A ')), 'm4a');
  assert.equal(sniffMedia(bytes('\0\0\0\x18ftypqt  ')), 'mov');
  assert.equal(sniffMedia(bytes('\0\0\0\x18ftypisom')), 'mp4');
  assert.equal(sniffMedia(bytes('hello world!')), undefined);
  assert.equal(sniffMedia(bytes('OggS\0\x02')), 'ogg');
});

test('study voices (T17-06): in turn by number, never the last one again, and never in the manifest', async () => {
  const { nextStudyVoice, studyVoiceKey, withUserAssets, STUDY_VOICE_SCENES } = await import('../src/index.ts');
  const v = (key: string, number: number) => ({ kind: 'voice' as const, key, number, hash: `h${key}${number}`, ext: 'ogg', bytes: 1, poster: false, addedAt: '' });
  const rows = [v('eva_right', 3), v('eva_right', 1), v('eva_right', 2), v('mio_right', 1)];
  assert.equal(studyVoiceKey('eva', 'right'), 'eva_right');
  assert.equal(STUDY_VOICE_SCENES.length, 7);
  assert.equal(nextStudyVoice(rows, 'eva_right')?.number, 1);
  assert.equal(nextStudyVoice(rows, 'eva_right', 1)?.number, 2);
  assert.equal(nextStudyVoice(rows, 'eva_right', 3)?.number, 1);
  // One voice: it plays again; none: nothing.
  assert.equal(nextStudyVoice(rows, 'mio_right', 1)?.number, 1);
  assert.equal(nextStudyVoice(rows, 'eva_wrong'), undefined);
  const m = { version: 1, generatedAt: '', bg: {}, bgm: {}, jingle: {}, fx: {} } as never;
  assert.deepEqual(withUserAssets(m, rows, (h) => h), m);
});
