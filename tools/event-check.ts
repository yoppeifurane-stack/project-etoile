/**
 * Checks draft event packs outside content/ (T6-16..T6-20): the real content plus the packs of a
 * directory (each `<id>.json` as `events/<id>.json`), linted together, and a count by kind, trigger,
 * fan service and romance. Exits with 1 when an event has an error.
 * Usage: node tools/event-check.ts <dir>
 * @see docs/02_gdd.md §11.8
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { lintContent, type ContentFile, type EventPack } from '../packages/content/src/index.ts';

const root = new URL('..', import.meta.url).pathname;
const extra = process.argv[2];
if (!extra) throw new Error('usage: node tools/event-check.ts <dir>');
const files: ContentFile[] = [];
const walk = (d: string, base: string) => {
  for (const name of readdirSync(d).sort()) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) walk(p, base);
    else if (name.endsWith('.json')) files.push({ path: relative(base, p).split(sep).join('/'), text: readFileSync(p, 'utf8') });
  }
};
walk(join(root, 'content'), join(root, 'content'));
const drafts = readdirSync(extra).filter((n) => n.endsWith('.json')).sort();
for (const n of drafts) files.push({ path: `events/${n}`, text: readFileSync(join(extra, n), 'utf8') });
const issues = lintContent(files).filter((i) => i.file.startsWith('events/') || i.severity === 'error');
for (const i of issues) console.log(`${i.severity === 'error' ? '✗' : '⚠'} ${i.file} ${i.where}: ${i.message}`);
const count = new Map<string, number>();
let n = 0;
for (const f of drafts) {
  let pack: EventPack;
  try {
    pack = JSON.parse(readFileSync(join(extra, f), 'utf8')) as EventPack;
  } catch {
    continue;
  }
  for (const e of pack.events ?? []) {
    n++;
    for (const k of [`kind ${e.kind}`, `trigger ${e.trigger}`, `fanService ${e.fanService ?? 0}`, `romance ${e.romance ?? 0}`]) count.set(k, (count.get(k) ?? 0) + 1);
  }
}
console.log(`${n} draft events in ${drafts.length} file(s): ${[...count].sort().map(([k, v]) => `${k}=${v}`).join(', ')}`);
const errors = issues.filter((i) => i.severity === 'error').length;
console.log(errors ? `✗ ${errors} error(s)` : '✓ no errors');
process.exit(errors ? 1 : 0);
