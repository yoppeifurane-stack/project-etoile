/**
 * Fails if deterministic packages use APIs that break reproducibility or purity.
 * @see CLAUDE.md "絶対に守るルール" 1–2, docs/07_tech_architecture.md §5
 * Usage: pnpm check:forbidden
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;

// packages/learning is intentionally excluded: SRS needs real dates.
const TARGETS = ['packages/engine/src', 'packages/core/src'];

const RULES: { pattern: RegExp; reason: string }[] = [
  { pattern: /\bMath\.random\b/, reason: 'use the injected Rng (PCG32)' },
  {
    pattern:
      /\bMath\.(exp|expm1|log|log1p|log2|log10|pow|sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|asinh|acosh|atanh|cbrt|hypot)\b/,
    reason: 'implementation-approximated; use dmath',
  },
  {
    pattern: /\*\*/,
    reason: 'exponent operator is implementation-approximated; multiply or use dmath',
  },
  { pattern: /\bDate\b/, reason: 'no wall-clock time in deterministic code' },
  {
    pattern: /\b(performance|crypto|process|window|document|globalThis)\b/,
    reason: 'no host APIs',
  },
  { pattern: /\brequire\(|from ['"]node:/, reason: 'no Node APIs' },
];

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.ts')) out.push(p);
  }
}

const files: string[] = [];
for (const t of TARGETS) {
  const dir = join(root, t);
  if (existsSync(dir)) walk(dir, files);
}

let violations = 0;
for (const file of files) {
  const lines = stripComments(readFileSync(file, 'utf8')).split('\n');
  lines.forEach((line, i) => {
    for (const rule of RULES) {
      if (rule.pattern.test(line)) {
        violations++;
        console.error(`${file.slice(root.length)}:${i + 1}  ${rule.reason}\n    ${line.trim()}`);
      }
    }
  });
}

if (violations > 0) {
  console.error(`\n${violations} forbidden API use(s).`);
  process.exit(1);
}
console.log(`✓ no forbidden APIs in ${files.length} file(s)`);
