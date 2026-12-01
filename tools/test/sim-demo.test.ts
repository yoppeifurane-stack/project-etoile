/**
 * Runs `tools/sim-demo.ts` as a command.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
const demo = (...args: string[]) =>
  spawnSync(process.execPath, [join(root, 'tools', 'sim-demo.ts'), ...args], {
    cwd: root,
    encoding: 'utf8',
  });

describe('pnpm sim:demo', () => {
  it('plays a whole match and prints the final score and totals', () => {
    const res = demo('5');
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /^Q1 15:00 {2}KICKOFF/m);
    assert.match(res.stdout, /FINAL {2}HOME \d+ - \d+ AWAY/);
    assert.match(res.stdout, /passing/);
  });

  it('prints the same match for the same seed', () => {
    assert.equal(demo('9').stdout, demo('9').stdout);
  });

  it('rejects an invalid seed', () => {
    assert.notEqual(demo('abc').status, 0);
  });
});
