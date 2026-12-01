/**
 * Runs `tools/ep-table.ts` with a small sample into a temporary file.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EpTableSchema } from '../../packages/content/src/index.ts';

const root = new URL('../../', import.meta.url).pathname;

describe('pnpm ep-table', () => {
  it('writes a valid table', () => {
    const out = join(mkdtempSync(join(tmpdir(), 'etoile-ep-')), 'ep_table.json');
    const res = spawnSync(
      process.execPath,
      [join(root, 'tools', 'ep-table.ts'), '--n', '3', '--out', out],
      {
        cwd: root,
        encoding: 'utf8',
      },
    );
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /1st & 10: own 25 -?\d/);
    const t = EpTableSchema.parse(JSON.parse(readFileSync(out, 'utf8')));
    assert.equal(t.matches, 3);
  });
});
