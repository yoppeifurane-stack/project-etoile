/**
 * Regenerates the golden match checksums (packages/engine/test/golden/matches.json).
 * Refuses when a checksum changed but ENGINE_VERSION did not: simulation changes must raise the
 * version (CLAUDE.md, docs/03 §14.3). Write the reason in the commit message.
 * Usage: pnpm golden:update
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { ENGINE_VERSION } from '../packages/engine/src/index.ts';
import { goldenChecksums } from '../packages/engine/test/golden/match-golden.ts';

const file = new URL('../packages/engine/test/golden/matches.json', import.meta.url);
let old: { engineVersion: string; checksums: Record<string, string> } | null = null;
try {
  old = JSON.parse(readFileSync(file, 'utf8'));
} catch {
  old = null;
}
const now = goldenChecksums();
const changed = old
  ? Object.keys(now).filter((k) => old!.checksums[k] !== now[k])
  : Object.keys(now);
if (old && changed.length === 0 && old.engineVersion === ENGINE_VERSION) {
  console.log(`✓ golden checksums unchanged (engine ${ENGINE_VERSION})`);
  process.exit(0);
}
// A raised version with the same checksums (a record outside the golden matches changed, T2-17)
// is written too, so the pin follows the version.
if (old && old.engineVersion === ENGINE_VERSION) {
  console.error(
    `✗ ${changed.length} golden checksum(s) changed (${changed.join(', ')}) but ENGINE_VERSION is still ${ENGINE_VERSION}.\n` +
      '  Raise ENGINE_VERSION (packages/engine/src/version.ts), then run pnpm golden:update again.',
  );
  process.exit(1);
}
writeFileSync(
  file,
  `${JSON.stringify({ engineVersion: ENGINE_VERSION, checksums: now }, null, 2)}\n`,
);
console.log(
  `✓ wrote ${Object.keys(now).length} golden checksums for engine ${ENGINE_VERSION} (${changed.length} changed)`,
);
