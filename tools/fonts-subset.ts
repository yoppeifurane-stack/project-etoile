/**
 * The bundled fonts (T12-12, docs/06 「デザインの決まり」): from a @fontsource package unpacked on the
 * developer's machine (`npm pack @fontsource/<font>`), copy only the slices whose characters the
 * game's own words use (`ja.json` and `content/`), and print their @font-face lines. Nothing is
 * read from the network at run time. Run by hand when the words or the fonts change:
 *
 *   node tools/fonts-subset.ts --pkg <unpacked>/package --font m-plus-rounded-1c --weights 500,700,800
 *   node tools/fonts-subset.ts --pkg <unpacked>/package --font baloo-2 --weights 700,800 --only latin
 *
 * @see docs/06_ui_ux.md 「デザインの決まり」
 */
import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const arg = (k: string) => {
  const i = process.argv.indexOf(k);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const pkg = arg('--pkg');
const font = arg('--font');
const weights = (arg('--weights') ?? '').split(',').filter(Boolean);
const only = arg('--only');
if (!pkg || !font || weights.length === 0) {
  console.error('usage: --pkg <dir> --font <name> --weights 500,700 [--only latin]');
  process.exit(2);
}
const root = new URL('..', import.meta.url).pathname;
const dest = join(root, 'apps/desktop/public/fonts', font);

/** Every character of the game's words. */
function usedChars(): Set<number> {
  const out = new Set<number>();
  const add = (s: string) => {
    for (const ch of s) out.add(ch.codePointAt(0)!);
  };
  add(readFileSync(join(root, 'apps/desktop/src/i18n/ja.json'), 'utf8'));
  const walk = (dir: string) => {
    for (const f of readdirSync(dir).sort()) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith('.json')) add(readFileSync(p, 'utf8'));
    }
  };
  walk(join(root, 'content'));
  for (let c = 0x20; c < 0x7f; c++) out.add(c);
  return out;
}

const ranges = (s: string): [number, number][] =>
  s.split(',').map((r) => {
    const [a, b] = r.trim().replace(/^U\+/i, '').split('-');
    return [parseInt(a!, 16), parseInt(b ?? a!, 16)];
  });

const used = usedChars();
mkdirSync(dest, { recursive: true });
let kept = 0;
let all = 0;
const family = font === 'baloo-2' ? 'Baloo 2' : 'M PLUS Rounded 1c';
for (const w of weights) {
  const css = readFileSync(join(pkg, `${w}.css`), 'utf8');
  for (const face of css.split('@font-face').slice(1)) {
    const file = /url\(\.\/files\/([^)]+\.woff2)\)/.exec(face)?.[1];
    const range = /unicode-range:\s*([^;]+);/.exec(face)?.[1];
    if (!file || !range) continue;
    if (only && !file.includes(`-${only}-`)) continue;
    all++;
    const rs = ranges(range);
    if (![...used].some((c) => rs.some(([a, b]) => c >= a && c <= b))) continue;
    kept++;
    copyFileSync(join(pkg, 'files', file), join(dest, file));
    console.log(
      `@font-face { font-family: '${family}'; font-style: normal; font-weight: ${w}; font-display: swap; src: url('/fonts/${font}/${file}') format('woff2'); unicode-range: ${range.trim()}; }`,
    );
  }
}
console.error(`${font}: ${kept} of ${all} slices`);
