/**
 * Runs `tools/strength-curve.ts` with a small sample.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;

describe('pnpm strength-curve', () => {
  it('prints the win rate by strength difference with the targets and writes the reports', () => {
    const out = mkdtempSync(join(tmpdir(), 'etoile-strength-'));
    const res = spawnSync(
      process.execPath,
      [join(root, 'tools', 'strength-curve.ts'), '--n', '6', '--diffs', '0,6', '--out', out],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /^\s*\+?6\s+\d+\.\d/m);
    assert.match(res.stdout, /64–68/);
    assert.ok(existsSync(join(out, 'strength-curve.md')));
    assert.match(readFileSync(join(out, 'strength-curve.html'), 'utf8'), /<svg/);
  });
});
