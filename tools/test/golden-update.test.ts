/**
 * `pnpm golden:update` leaves the pins alone when nothing changed.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;

describe('pnpm golden:update', () => {
  it('reports unchanged checksums', () => {
    const res = spawnSync(process.execPath, [join(root, 'tools', 'golden-update.ts')], {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /unchanged/);
  });
});
