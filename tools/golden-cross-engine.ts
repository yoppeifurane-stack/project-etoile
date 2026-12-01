/**
 * Runs the golden digest under V8 (Node) and JavaScriptCore (Bun) and compares.
 * macOS players run the game on JavaScriptCore (WKWebView); Windows on V8 (WebView2).
 * @see docs/07_tech_architecture.md §5
 * Usage: pnpm check:golden-jsc   (requires Bun: https://bun.sh)
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const script = join(root, 'packages/engine/test/golden/print-digest.ts');

function run(cmd: string): string | null {
  const res = spawnSync(cmd, [script], { encoding: 'utf8' });
  if (res.error || res.status !== 0) return null;
  return res.stdout.trim();
}

const v8 = run(process.execPath);
const bunCandidates = ['bun', join(homedir(), '.bun', 'bin', 'bun')];
let jsc: string | null = null;
for (const c of bunCandidates) {
  if (c !== 'bun' && !existsSync(c)) continue;
  jsc = run(c);
  if (jsc) break;
}

console.log(`V8 (Node)            : ${v8 ?? 'failed'}`);
if (!jsc) {
  console.log('JavaScriptCore (Bun) : SKIPPED — install Bun to run the cross-engine check');
  process.exit(v8 ? 0 : 1);
}
console.log(`JavaScriptCore (Bun) : ${jsc}`);
if (v8 !== jsc) {
  console.error('✗ digests differ: the engine is not deterministic across JavaScript engines');
  process.exit(1);
}
console.log('✓ identical');
