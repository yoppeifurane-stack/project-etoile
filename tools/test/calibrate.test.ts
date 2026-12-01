/**
 * Runs `tools/calibrate.ts` as a command with a small sample.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;

describe('pnpm calibrate', () => {
  it('prints the KPIs with their targets and the pass diagnostics', () => {
    const res = spawnSync(process.execPath, [join(root, 'tools', 'calibrate.ts'), '--n', '20'], {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /completion %\s+\d/);
    assert.match(res.stdout, /sack % \(per dropback\)\s+\d/);
    assert.match(res.stdout, /separation at the catch: mean \d/);
    assert.match(res.stdout, /pressure: \d/);
    assert.match(res.stdout, /interceptions: \d+/);
    assert.match(res.stdout, /runs: \d+ \| yards to first contact/);
    assert.match(res.stdout, /punts: \d+ \| gross/);
    assert.match(res.stdout, /two-point: /);
    assert.match(res.stdout, /penalties per team per game/);
    assert.match(res.stdout, /red zone TD %\s+\d/);
    assert.match(res.stdout, /injuries \(all severities\)\s+\d/);
  });

  it('is the same for the same seed', () => {
    const run = () =>
      spawnSync(
        process.execPath,
        [join(root, 'tools', 'calibrate.ts'), '--n', '5', '--seed', '3'],
        { cwd: root, encoding: 'utf8' },
      ).stdout;
    assert.equal(run(), run());
  });
});
