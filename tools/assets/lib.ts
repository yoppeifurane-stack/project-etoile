/**
 * The asset build without the converters (testable): reading `raw_assets/`, the manifest from the
 * output folder, the to-do list and the summary.
 * @see docs/12_assets.md §3, §4, §9
 */
import { readdirSync, statSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ASSET_KINDS, parseName, allNeeds, has, promptFor, isFirst,
  type AssetKind, type Manifest, type ManifestEntry, type ParsedName, type Prompts, type Scenes, type Vocabulary,
} from '../../packages/assets/src/index.ts';
/** The texts of the generated files (Japanese, for the user; `tools/assets/ja.json`). */
export interface Text {
  readonly todoTitle: string;
  readonly todoIntro: string;
  readonly todoStatus: string;
  readonly todoFirst: string;
  readonly todoRequired: string;
  readonly todoOptional: string;
  readonly todoNone: string;
  readonly name: string;
  readonly folder: string;
  readonly summaryTitle: string;
  readonly added: string;
  readonly warnings: string;
  readonly badNames: string;
  readonly badHint: string;
  readonly failed: string;
  readonly total: string;
  readonly none: string;
  readonly dryRun: string;
  readonly warnLong: string;
  readonly warnSmall: string;
  readonly warnTotal: string;
  readonly warnSubfolder: string;
  readonly duplicate: string;
  readonly todoWide: string;
  readonly todoWideIntro: string;
  readonly portrait: string;
  readonly landscape: string;
  readonly warnShape: string;
  readonly kinds: Readonly<Record<AssetKind, string>>;
}
export const TEXT = JSON.parse(readFileSync(new URL('./ja.json', import.meta.url), 'utf8')) as Text;

/** Fills `{name}` in a text. */
export const t = (s: string, v: Readonly<Record<string, string | number>> = {}): string => s.replace(/\{([a-zA-Z]+)\}/g, (_, k: string) => String(v[k] ?? ''));

/** The size in MB (one decimal). */
export const mb = (bytes: number): string => `${(bytes / 1048576).toFixed(1)}MB`;

export interface RawFile { readonly kind: AssetKind; readonly path: string; readonly file: string; readonly parsed: ParsedName }
export interface BadFile { readonly kind: AssetKind; readonly file: string; readonly reason: string; readonly suggestions: readonly string[] }
export interface Scan { readonly ok: RawFile[]; readonly bad: BadFile[]; readonly warnings: string[] }

const IGNORED = new Set(['readme.md', '.gitkeep', '.ds_store', 'thumbs.db']);

/** The output name of a parsed file (`key[_n][_wide].ext`, AS-12). */
export const outName = (p: { key: string; index: number; wide?: boolean }, ext: string): string =>
  `${p.key}${p.index > 1 ? `_${p.index}` : ''}${p.wide ? '_wide' : ''}.${ext}`;

/** Reads `raw_assets/<kind>/` (files only, sorted). @see docs/12 §3 */
export function scanRaw(rawDir: string, v: Vocabulary): Scan {
  const ok: RawFile[] = [];
  const bad: BadFile[] = [];
  const warnings: string[] = [];
  for (const kind of ASSET_KINDS) {
    const dir = join(rawDir, kind);
    if (!existsSync(dir)) continue;
    const seen = new Map<string, string>();
    for (const file of readdirSync(dir).sort()) {
      if (IGNORED.has(file.toLowerCase())) continue;
      const path = join(dir, file);
      if (statSync(path).isDirectory()) {
        warnings.push(t(TEXT.warnSubfolder, { file: `${kind}/${file}/` }));
        continue;
      }
      const parsed = parseName(kind, file, v);
      if (!parsed.ok) {
        bad.push({ kind, file, reason: parsed.reason, suggestions: parsed.suggestions });
        continue;
      }
      const id = `${parsed.key}#${parsed.index}${parsed.wide ? '#wide' : ''}`;
      const other = seen.get(id);
      if (other !== undefined) {
        bad.push({ kind, file, reason: t(TEXT.duplicate, { other }), suggestions: [] });
        continue;
      }
      seen.set(id, file);
      ok.push({ kind, path, file, parsed });
    }
  }
  return { ok, bad, warnings };
}

const OUT_EXT: Readonly<Record<AssetKind, string>> = { bg: 'webp', bgm: 'mp3', jingle: 'mp3', fx: 'mp4' };
export { OUT_EXT };

/** The bytes of every file under a folder. */
export function folderBytes(dir: string): number {
  if (!existsSync(dir)) return 0;
  let n = 0;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    const s = statSync(p);
    n += s.isDirectory() ? folderBytes(p) : s.size;
  }
  return n;
}

/**
 * The manifest from the output folder. An entry of the previous manifest with the same file and
 * size is kept (no probe); otherwise `probe` measures it. @see docs/12 §4
 */
export function buildManifest(
  publicDir: string,
  v: Vocabulary,
  prev: Manifest,
  probeFile: (path: string) => { width?: number; height?: number; seconds?: number },
): Manifest {
  const lists: Record<AssetKind, Record<string, { index: number; entry: ManifestEntry }[]>> = { bg: {}, bgm: {}, jingle: {}, fx: {} };
  const prevByFile = new Map<string, ManifestEntry>();
  for (const kind of ASSET_KINDS) for (const es of Object.values(prev[kind])) for (const e of es) prevByFile.set(e.file, e);
  for (const kind of ASSET_KINDS) {
    const dir = join(publicDir, kind);
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir).sort()) {
      const path = join(dir, file);
      if (statSync(path).isDirectory() || !file.endsWith(`.${OUT_EXT[kind]}`)) continue;
      const p = parseName(kind, file, v);
      if (!p.ok) continue;
      const rel = `${kind}/${file}`;
      const bytes = statSync(path).size;
      const old = prevByFile.get(rel);
      const stem = file.slice(0, -OUT_EXT[kind].length - 1);
      const thumb = kind === 'bg' && existsSync(join(dir, 'thumb', `${stem}.webp`)) ? `bg/thumb/${stem}.webp` : undefined;
      const poster = kind === 'fx' && existsSync(join(dir, `${stem}.webp`)) ? `fx/${stem}.webp` : undefined;
      let entry: ManifestEntry;
      if (old && old.bytes === bytes) entry = old;
      else {
        const m = probeFile(path);
        entry = {
          file: rel,
          bytes,
          ...(thumb ? { thumb } : {}),
          ...(poster ? { poster } : {}),
          ...(kind === 'bg' || kind === 'fx' ? (m.width !== undefined ? { width: m.width, height: m.height! } : {}) : {}),
          ...(kind !== 'bg' && m.seconds !== undefined ? { seconds: m.seconds } : {}),
        };
      }
      // A background's shape (AS-12): from its size, else from its name (`_wide` is landscape).
      if (kind === 'bg' && entry.orientation === undefined) {
        const shape = entry.width !== undefined && entry.height !== undefined ? (entry.height > entry.width ? 'portrait' : 'landscape') : p.wide ? 'landscape' : 'portrait';
        entry = { ...entry, orientation: shape };
      }
      (lists[kind][p.key] ??= []).push({ index: p.index * 2 + (p.wide ? 1 : 0), entry });
    }
  }
  const out = { version: 1 as const, totalBytes: folderBytes(publicDir), bg: {}, bgm: {}, jingle: {}, fx: {} } as {
    version: 1; totalBytes: number; bg: Record<string, ManifestEntry[]>; bgm: Record<string, ManifestEntry[]>; jingle: Record<string, ManifestEntry[]>; fx: Record<string, ManifestEntry[]>;
  };
  for (const kind of ASSET_KINDS) {
    for (const key of Object.keys(lists[kind]).sort()) out[kind][key] = lists[kind][key]!.sort((a, b) => a.index - b.index).map((x) => x.entry);
  }
  return out;
}

const EXT_HINT: Readonly<Record<AssetKind, string>> = { bg: '.png / .jpg', bgm: '.mp3 / .wav', jingle: '.mp3 / .wav', fx: '.mp4 / .gif' };

/** `docs/assets-todo.md`. @see docs/12 §9 */
export function todoMarkdown(m: Manifest, v: Vocabulary, scenes: Scenes, prompts: Prompts): string {
  const needs = allNeeds(v, scenes);
  const required = needs.filter((n) => !n.optional);
  const missing = needs.filter((n) => !has(m, n));
  const row = (n: { kind: AssetKind; key: string }): string =>
    `| ${TEXT.kinds[n.kind]} | \`${n.key}\` | \`raw_assets/${n.kind}/\` (${EXT_HINT[n.kind]}) | ${promptFor(n.kind, n.key, v, prompts).replace(/\|/g, '\\|')} |`;
  const table = (list: readonly { kind: AssetKind; key: string }[]): string[] =>
    list.length === 0 ? [TEXT.todoNone] : [`| | ${TEXT.name} | ${TEXT.folder} | Prompt |`, '|---|---|---|---|', ...list.map(row)];
  // The optional landscape backgrounds (AS-12): one per required background without one yet.
  const hasWide = (key: string): boolean => (m.bg[key] ?? []).some((e) => e.orientation === 'landscape' || (e.width !== undefined && e.height !== undefined && e.width >= e.height));
  const wides = required.filter((n) => n.kind === 'bg' && !hasWide(n.key));
  const wideTable =
    wides.length === 0
      ? [TEXT.todoNone]
      : [`| | ${TEXT.name} | ${TEXT.folder} | Prompt |`, '|---|---|---|---|', ...wides.map((n) => `| ${TEXT.kinds.bg} | \`${n.key}_${v.bg.wide}\` | \`raw_assets/bg/\` (${EXT_HINT.bg}) | ${promptFor('bg', n.key, v, prompts, true).replace(/\|/g, '\\|')} |`)];
  const first = missing.filter((n) => isFirst(n, needs, scenes));
  const rest = missing.filter((n) => !isFirst(n, needs, scenes));
  return [
    `# ${TEXT.todoTitle}`,
    '',
    TEXT.todoIntro,
    '',
    t(TEXT.todoStatus, {
      have: needs.length - missing.length, total: needs.length,
      haveRequired: required.filter((n) => has(m, n)).length, required: required.length, size: mb(m.totalBytes),
    }),
    '',
    `## ${TEXT.todoFirst}`,
    '',
    ...table(first),
    '',
    `## ${TEXT.todoRequired}`,
    '',
    ...table(rest.filter((n) => !n.optional)),
    '',
    `## ${TEXT.todoOptional}`,
    '',
    ...table(rest.filter((n) => n.optional)),
    '',
    `## ${TEXT.todoWide}`,
    '',
    TEXT.todoWideIntro,
    '',
    ...wideTable,
    '',
  ].join('\n');
}

export interface BuildResult {
  readonly added: string[];
  readonly warnings: string[];
  readonly bad: BadFile[];
  readonly failed: { file: string; error: string }[];
  readonly totalBytes: number;
  readonly dryRun: boolean;
}

/** Whether the result needs the user's attention (an Issue). */
export const needsAttention = (r: BuildResult): boolean => r.bad.length > 0 || r.failed.length > 0 || r.warnings.length > 0;

/** `tools/assets/out/summary.md` (the Issue body). @see docs/12 §3 */
export function summaryMarkdown(r: BuildResult): string {
  const list = (xs: readonly string[]): string[] => (xs.length === 0 ? [`- ${TEXT.none}`] : xs.map((x) => `- ${x}`));
  return [
    `## ${TEXT.summaryTitle}${r.dryRun ? ` ${TEXT.dryRun}` : ''}`,
    '',
    `### ${TEXT.badNames}`,
    '',
    ...(r.bad.length === 0
      ? [`- ${TEXT.none}`]
      : [TEXT.badHint, '', ...r.bad.map((b) => `- \`raw_assets/${b.kind}/${b.file}\`: ${b.reason}${b.suggestions.length ? ` → ${b.suggestions.map((s) => `\`${s}\``).join(', ')}` : ''}`)]),
    '',
    `### ${TEXT.failed}`,
    '',
    ...list(r.failed.map((f) => `\`${f.file}\`: ${f.error}`)),
    '',
    `### ${TEXT.warnings}`,
    '',
    ...list(r.warnings),
    '',
    `### ${TEXT.added}`,
    '',
    ...list(r.added.map((a) => `\`${a}\``)),
    '',
    `${TEXT.total}: ${mb(r.totalBytes)}`,
    '',
  ].join('\n');
}
