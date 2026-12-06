/**
 * `pnpm assets:build`: converts `raw_assets/` into `apps/desktop/public/assets/`, rewrites the
 * manifest and `docs/assets-todo.md`, deletes the processed raw files and writes a summary.
 *
 *   pnpm assets:build [--dry-run] [--root <dir>]
 *
 * `--root` (tests) points at a folder with `raw_assets/`, `apps/desktop/public/assets/`,
 * `content/assets/` and `docs/`. Writes `issue=true|false` to `$GITHUB_OUTPUT` when set.
 * @see docs/12_assets.md §3
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EMPTY_MANIFEST, type Manifest, type Prompts, type Scenes, type Vocabulary } from '../../packages/assets/src/index.ts';
import { hasCommand, probe, toMp3, toMp4, toWebp } from './convert.ts';
import { TEXT, buildManifest, mb, needsAttention, outName, scanRaw, summaryMarkdown, t, todoMarkdown, OUT_EXT, type BuildResult } from './lib.ts';

const LIMIT_TOTAL = 700 * 1048576;
const FX_MAX_SECONDS = 8;
/** A background's long side (portrait 1707×2560, landscape 2560×1440; never enlarged). */
const BG_LONG = 2560;

/** Runs the build in a root folder. */
export function buildAssets(root: string, dryRun: boolean): BuildResult {
  const read = <T>(p: string): T => JSON.parse(readFileSync(join(root, p), 'utf8')) as T;
  const v = read<Vocabulary>('content/assets/vocabulary.json');
  const scenes = read<Scenes>('content/assets/scenes.json');
  const prompts = read<Prompts>('content/assets/prompts.json');
  const manifestPath = join(root, 'content/assets/manifest.generated.json');
  const prev = existsSync(manifestPath) ? (JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest) : EMPTY_MANIFEST;
  const publicDir = join(root, 'apps/desktop/public/assets');
  const scan = scanRaw(join(root, 'raw_assets'), v);
  const added: string[] = [];
  const warnings = [...scan.warnings];
  const failed: { file: string; error: string }[] = [];

  if (!dryRun && scan.ok.length > 0) {
    for (const cmd of ['ffmpeg', 'ffprobe', 'cwebp']) if (!hasCommand(cmd)) throw new Error(`${cmd} is not installed`);
    for (const f of scan.ok) {
      const name = outName(f.parsed, OUT_EXT[f.kind]);
      const stem = name.slice(0, name.lastIndexOf('.'));
      const out = join(publicDir, f.kind, name);
      const tmp = `${out}.tmp.${OUT_EXT[f.kind]}`;
      mkdirSync(dirname(out), { recursive: true });
      try {
        if (f.kind === 'bg') {
          mkdirSync(join(publicDir, 'bg/thumb'), { recursive: true });
          toWebp(f.path, tmp, BG_LONG, 85);
          toWebp(tmp, join(publicDir, 'bg/thumb', `${stem}.webp`), 480, 80);
          const m = probe(tmp);
          if (m.width !== undefined && Math.max(m.width, m.height!) < BG_LONG) warnings.push(`bg/${name}: ${t(TEXT.warnSmall, { px: Math.max(m.width, m.height!) })}`);
          // The base is portrait (AS-12); `_wide` names the landscape one. A shape that disagrees is warned.
          if (m.width !== undefined && m.height !== undefined && (m.width >= m.height) !== f.parsed.wide)
            warnings.push(`bg/${name}: ${t(TEXT.warnShape, { named: f.parsed.wide ? TEXT.landscape : TEXT.portrait, shape: m.width >= m.height ? TEXT.landscape : TEXT.portrait })}`);
        } else if (f.kind === 'bgm') toMp3(f.path, tmp, -18, -1.5, 192);
        else if (f.kind === 'jingle') toMp3(f.path, tmp, -16, -1.5, 192);
        else {
          toMp4(f.path, tmp, join(publicDir, 'fx', `${stem}.webp`), 1280);
          const s = probe(tmp).seconds;
          if (s !== undefined && s > FX_MAX_SECONDS) warnings.push(`fx/${name}: ${t(TEXT.warnLong, { seconds: s })}`);
        }
        renameSync(tmp, out);
        rmSync(f.path);
        added.push(`${f.kind}/${name}`);
      } catch (e) {
        rmSync(tmp, { force: true });
        failed.push({ file: `raw_assets/${f.kind}/${f.file}`, error: (e as Error).message.slice(0, 300) });
      }
    }
  } else if (dryRun) {
    // The dry run reads the names only; a background says which shape its name is for (AS-12).
    for (const f of scan.ok)
      added.push(`${f.kind}/${outName(f.parsed, OUT_EXT[f.kind])}${f.kind === 'bg' ? `（${f.parsed.wide ? TEXT.landscape : TEXT.portrait}）` : ''}`);
  }

  const manifest = dryRun ? prev : buildManifest(publicDir, v, prev, probe);
  if (manifest.totalBytes > LIMIT_TOTAL) warnings.push(t(TEXT.warnTotal, { size: mb(manifest.totalBytes) }));
  const result: BuildResult = { added, warnings, bad: scan.bad, failed, totalBytes: manifest.totalBytes, dryRun };
  const outDir = join(root, 'tools/assets/out');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'summary.md'), summaryMarkdown(result));
  if (!dryRun) {
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    mkdirSync(join(root, 'docs'), { recursive: true });
    writeFileSync(join(root, 'docs/assets-todo.md'), todoMarkdown(manifest, v, scenes, prompts));
  }
  return result;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--root');
  const root = i >= 0 ? args[i + 1]! : join(dirname(fileURLToPath(import.meta.url)), '../..');
  const r = buildAssets(root, args.includes('--dry-run'));
  console.log(summaryMarkdown(r));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `issue=${needsAttention(r)}\nadded=${r.added.length}\n`);
}
