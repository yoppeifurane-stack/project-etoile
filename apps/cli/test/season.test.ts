/**
 * `pnpm season` runs a whole season from the command line (T1-26).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const root = new URL('../../../', import.meta.url).pathname;
const run = (args: string[]) =>
  spawnSync(process.execPath, [join(root, 'apps', 'cli', 'src', 'season.ts'), ...args], {
    cwd: root,
    encoding: 'utf8',
  });

describe('pnpm season', () => {
  it('prints the weeks, the standings, the playoffs and the champion', () => {
    const res = run(['--seed', '3']);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /^Week 18$/m);
    assert.match(res.stdout, /^Soleil East$/m);
    assert.match(res.stdout, /^Lune West$/m);
    assert.match(res.stdout, /Soleil seeds: 1 [A-Z]{3}/);
    assert.match(res.stdout, /Wild card/);
    assert.match(res.stdout, /Divisional/);
    assert.match(res.stdout, /Conference/);
    assert.match(res.stdout, /Étoile Bowl/);
    assert.match(res.stdout, /^Champion: [^()]+ \([A-Z]{3}\)$/m);
  });
});
