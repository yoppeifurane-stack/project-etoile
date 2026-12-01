/**
 * Checks every JSON file under content/ (schemas, file names, duplicate ids, cross-file
 * references, unused items) and prints the problems grouped by file.
 * Exits with 1 when there is an error; warnings alone pass.
 * @see docs/08_data_model.md §12
 * Usage: pnpm content:lint [dir]   (dir defaults to <repo>/content)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { lintContent, type ContentFile, type LintIssue } from '../packages/content/src/index.ts';

const root = new URL('..', import.meta.url).pathname;
const dir = resolve(process.argv[2] ?? join(root, 'content'));
const rel = relative(process.cwd(), dir);
const shown = rel.startsWith('..') ? dir : rel || '.';

const files: ContentFile[] = [];
const walk = (d: string) => {
  for (const name of readdirSync(d).sort()) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith('.json')) {
      files.push({ path: relative(dir, p).split(sep).join('/'), text: readFileSync(p, 'utf8') });
    }
  }
};
walk(dir);

const issues = lintContent(files);
const byFile = new Map<string, LintIssue[]>();
for (const i of issues) byFile.set(i.file, [...(byFile.get(i.file) ?? []), i]);

const width = Math.min(40, Math.max(0, ...issues.map((i) => i.where.length)));
// Real files first (alphabetical), then notes such as "(content)".
const order = (f: string) => `${f.startsWith('(') ? 1 : 0}${f}`;
for (const file of [...byFile.keys()].sort((a, b) => (order(a) < order(b) ? -1 : 1))) {
  const list = byFile.get(file)!;
  const mark = list.some((i) => i.severity === 'error') ? '✗' : '⚠';
  console.log(`${mark} ${file.startsWith('(') ? file : `${shown}/${file}`}`);
  for (const i of list) {
    console.log(`    ${i.where.padEnd(width)}  ${i.message}`);
  }
}

const errors = issues.filter((i) => i.severity === 'error').length;
const warnings = issues.length - errors;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const summary = `${plural(errors, 'error')}, ${plural(warnings, 'warning')} in ${plural(files.length, 'file')}`;
if (errors > 0) {
  console.error(`\n✗ ${summary}`);
  process.exit(1);
}
console.log(`${issues.length > 0 ? '\n' : ''}✓ ${summary}`);
