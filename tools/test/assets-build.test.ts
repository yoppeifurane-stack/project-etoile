import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildAssets } from '../assets/build.ts';
import { hasCommand } from '../assets/convert.ts';
import { scanRaw, todoMarkdown, summaryMarkdown, needsAttention } from '../assets/lib.ts';
import { EMPTY_MANIFEST, type Manifest, type Prompts, type Scenes, type Vocabulary } from '../../packages/assets/src/index.ts';

const repo = new URL('../../', import.meta.url).pathname;
const content = (f: string): unknown => JSON.parse(readFileSync(join(repo, 'content/assets', f), 'utf8'));
const v = content('vocabulary.json') as Vocabulary;
const scenes = content('scenes.json') as Scenes;
const prompts = content('prompts.json') as Prompts;
const tools = ['ffmpeg', 'ffprobe', 'cwebp'].every(hasCommand);

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'etoile-assets-test-'));
  cpSync(join(repo, 'content/assets'), join(root, 'content/assets'), { recursive: true });
  for (const k of ['bg', 'bgm', 'jingle', 'fx']) mkdirSync(join(root, 'raw_assets', k), { recursive: true });
  return root;
}
const ff = (...args: string[]): void => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args]);
  assert.equal(r.status, 0, String(r.stderr));
};

test('scan: good names, bad names with suggestions, duplicates, ignored files', () => {
  const root = tempRoot();
  try {
    for (const f of ['bg/cafe_day.png', 'bg/Cafe Night.png', 'bg/cafe_day.jpg', 'bg/README.md', 'bgm/home_calm_2.wav', 'fx/win.gif', 'jingle/touchdwn.mp3']) writeFileSync(join(root, 'raw_assets', f), 'x');
    const s = scanRaw(join(root, 'raw_assets'), v);
    assert.deepEqual(s.ok.map((f) => `${f.kind}/${f.file}`), ['bg/cafe_day.jpg', 'bgm/home_calm_2.wav', 'fx/win.gif']);
    assert.deepEqual(s.bad.map((b) => b.file).sort(), ['Cafe Night.png', 'cafe_day.png', 'touchdwn.mp3']);
    assert.equal(s.bad.find((b) => b.file === 'Cafe Night.png')!.suggestions[0], 'cafe_night.png');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('todo: the first ten on top, then required, then the weather variants', () => {
  const md = todoMarkdown(EMPTY_MANIFEST, v, scenes, prompts);
  const firstSection = md.slice(md.indexOf('## '), md.indexOf('## ', md.indexOf('## ') + 3));
  for (const k of scenes.first) assert.ok(firstSection.includes(`\`${k}\``), k);
  assert.ok(md.includes('`stadium_night_rain`'));
  assert.ok(md.includes('No people, no text, no logos'));
  const m: Manifest = { ...EMPTY_MANIFEST, bg: { office_day: [{ file: 'bg/office_day.webp', bytes: 1 }] } };
  assert.ok(!todoMarkdown(m, v, scenes, prompts).includes('| `office_day` |'));
});

test('dry run: portrait names and `_wide` names read, nothing converted (AS-12)', () => {
  const root = tempRoot();
  try {
    for (const f of ['bg/office_day.png', 'bg/office_day_wide.png', 'bg/city_evening_rain_2_wide.jpg', 'bg/office_day_wide_2.png']) writeFileSync(join(root, 'raw_assets', f), 'x');
    const r = buildAssets(root, true);
    assert.deepEqual(r.added.sort(), ['bg/city_evening_rain_2_wide.webp（横）', 'bg/office_day.webp（縦）', 'bg/office_day_wide.webp（横）']);
    assert.deepEqual(r.bad.map((b) => b.file), ['office_day_wide_2.png']);
    assert.ok(existsSync(join(root, 'raw_assets/bg/office_day.png')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('todo: the backgrounds are portrait; the landscape ones are optional, last (AS-12)', () => {
  const md = todoMarkdown(EMPTY_MANIFEST, v, scenes, prompts);
  const wide = md.slice(md.lastIndexOf('## '));
  assert.ok(wide.includes('`office_day_wide`') && wide.includes('Widescreen 16:9'));
  assert.ok(md.slice(0, md.lastIndexOf('## ')).includes('vertical 2:3 portrait'));
  assert.ok(!md.slice(0, md.lastIndexOf('## ')).includes('Widescreen'));
  const m: Manifest = { ...EMPTY_MANIFEST, bg: { office_day: [{ file: 'bg/office_day_wide.webp', bytes: 1, orientation: 'landscape' }] } };
  const md2 = todoMarkdown(m, v, scenes, prompts);
  assert.ok(!md2.includes('`office_day_wide`'));
});

test('summary: bad names and the attention flag', () => {
  const r = { added: ['bg/cafe_day.webp'], warnings: [], bad: [{ kind: 'bg' as const, file: 'x.png', reason: 'r', suggestions: ['cafe_day.png'] }], failed: [], totalBytes: 2097152, dryRun: false };
  const md = summaryMarkdown(r);
  assert.ok(md.includes('`raw_assets/bg/x.png`') && md.includes('`cafe_day.png`') && md.includes('2.0MB'));
  assert.equal(needsAttention(r), true);
  assert.equal(needsAttention({ ...r, bad: [] }), false);
});

test('build: converts dummy media, writes the manifest and the to-do, deletes the raw files', { skip: !tools && 'ffmpeg, ffprobe or cwebp is missing' }, () => {
  const root = tempRoot();
  const raw = (f: string): string => join(root, 'raw_assets', f);
  try {
    ff('-f', 'lavfi', '-i', 'color=c=0x336699:s=3000x1688', '-frames:v', '1', raw('bg/stadium_night.png'));
    ff('-f', 'lavfi', '-i', 'color=c=0x996633:s=1200x675', '-frames:v', '1', raw('bg/office_day_2.jpg'));
    // AS-12: the base is portrait (2:3, long side 2560); `_wide` is the landscape one.
    ff('-f', 'lavfi', '-i', 'color=c=0x669933:s=2048x3072', '-frames:v', '1', raw('bg/cafe_day.png'));
    ff('-f', 'lavfi', '-i', 'color=c=0x339966:s=3000x1688', '-frames:v', '1', raw('bg/cafe_day_wide.png'));
    ff('-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', raw('bgm/home_calm.wav'));
    ff('-f', 'lavfi', '-i', 'sine=frequency=880:duration=2', raw('jingle/touchdown.wav'));
    ff('-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=10:duration=1', raw('fx/win.gif'));
    ff('-f', 'lavfi', '-i', 'testsrc=size=1920x1080:rate=10:duration=9', '-pix_fmt', 'yuv420p', raw('fx/touchdown.mp4'));
    writeFileSync(raw('bg/Stadium Day.png'), 'not an image');
    const r = buildAssets(root, false);
    assert.deepEqual(r.added.sort(), ['bg/cafe_day.webp', 'bg/cafe_day_wide.webp', 'bg/office_day_2.webp', 'bg/stadium_night.webp', 'bgm/home_calm.mp3', 'fx/touchdown.mp4', 'fx/win.mp4', 'jingle/touchdown.mp3']);
    assert.equal(r.failed.length, 0);
    assert.equal(r.bad.length, 1);
    assert.ok(r.warnings.some((w) => w.startsWith('fx/touchdown.mp4')));
    assert.ok(r.warnings.some((w) => w.startsWith('bg/office_day_2.webp')));
    assert.ok(existsSync(raw('bg/Stadium Day.png')) && !existsSync(raw('bg/stadium_night.png')));
    const m = JSON.parse(readFileSync(join(root, 'content/assets/manifest.generated.json'), 'utf8')) as Manifest;
    assert.deepEqual(m.bg.stadium_night![0], { file: 'bg/stadium_night.webp', bytes: m.bg.stadium_night![0]!.bytes, thumb: 'bg/thumb/stadium_night.webp', width: 2560, height: 1440, orientation: 'landscape' });
    // a landscape picture without `_wide` is warned; its shape is what is recorded
    assert.ok(r.warnings.some((w) => w.startsWith('bg/stadium_night.webp') && w.includes('横長')), r.warnings.join('\n'));
    assert.deepEqual(m.bg.cafe_day!.map((e) => [e.file, e.width, e.height, e.orientation]), [
      ['bg/cafe_day.webp', 1707, 2560, 'portrait'],
      ['bg/cafe_day_wide.webp', 2560, 1440, 'landscape'],
    ]);
    assert.ok(!r.warnings.some((w) => w.startsWith('bg/cafe_day')), r.warnings.join('\n'));
    assert.equal(m.bg.office_day![0]!.width, 1200);
    assert.ok(Math.abs(m.bgm.home_calm![0]!.seconds! - 4) < 0.2);
    assert.equal(m.fx.win![0]!.poster, 'fx/win.webp');
    assert.equal(m.fx.touchdown![0]!.width, 1280);
    assert.ok(m.totalBytes > 0);
    // loudness of the jingle near -16 LUFS
    const er = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', join(root, 'apps/desktop/public/assets/jingle/touchdown.mp3'), '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' });
    const lufs = Number(/I:\s+(-?[\d.]+) LUFS\s*\n\s*Threshold/.exec(er.stderr)?.[1]);
    assert.ok(Math.abs(lufs + 16) < 1.5, `jingle at ${lufs} LUFS`);
    const todo = readFileSync(join(root, 'docs/assets-todo.md'), 'utf8');
    assert.ok(!todo.includes('| `stadium_night` |') && todo.includes('| `office_night` |'));
    // a second run with nothing new keeps the entries (no probe needed) and adds nothing
    const again = buildAssets(root, false);
    assert.equal(again.added.length, 0);
    assert.deepEqual(JSON.parse(readFileSync(join(root, 'content/assets/manifest.generated.json'), 'utf8')), m);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
