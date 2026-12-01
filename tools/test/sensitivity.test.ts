/**
 * Runs `tools/sensitivity.ts` with a small sample.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
const run = (args: string[]) =>
  spawnSync(process.execPath, [join(root, 'tools', 'sensitivity.ts'), ...args], {
    cwd: root,
    encoding: 'utf8',
  });

describe('pnpm sensitivity', () => {
  it('prints the KPIs at −10% / base / +10% of a coefficient and writes a report', () => {
    const out = mkdtempSync(join(tmpdir(), 'etoile-sens-'));
    const res = run(['fg.center', '--n', '4', '--out', out]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /fg\.center/);
    assert.match(res.stdout, /FG %\s+-?\d/);
    assert.ok(existsSync(join(out, 'sensitivity.md')));
  });

  it('refuses an unknown key', () => {
    const res = run(['nope.key', '--n', '2', '--out', mkdtempSync(join(tmpdir(), 'etoile-sens-'))]);
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /not a number/);
  });
});
