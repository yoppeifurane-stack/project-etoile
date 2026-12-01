/**
 * Runs `tools/matchup.ts` as a command with a small sample.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;

describe('pnpm matchup', () => {
  it('prints a matrix of pass concepts by defensive calls and writes the heat map', () => {
    const out = mkdtempSync(join(tmpdir(), 'etoile-matchup-'));
    const res = spawnSync(
      process.execPath,
      [join(root, 'tools', 'matchup.ts'), '--n', '20', '--out', out],
      {
        cwd: root,
        encoding: 'utf8',
      },
    );
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /C3/);
    assert.match(res.stdout, /^SG_DBL_SMASH\s+-?\d/m);
    assert.match(res.stdout, /^SG_FOUR_VERTS\s+-?\d/m);
    assert.match(res.stdout, /^EPA per play/);
    assert.match(res.stdout, /dominant pass concept: /);
    assert.match(res.stdout, /cells beyond ±0.35 EPA/);
    const html = readFileSync(join(out, 'matchup.html'), 'utf8');
    assert.match(html, /<table/);
    assert.match(html, /SG_DBL_SMASH/);
  });
});
