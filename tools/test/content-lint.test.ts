/**
 * Runs `tools/content-lint.ts` as a command, on the real content and on a broken copy.
 */
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
const tool = join(root, 'tools', 'content-lint.ts');

function lint(dir?: string) {
  const res = spawnSync(process.execPath, dir ? [tool, dir] : [tool], {
    cwd: root,
    encoding: 'utf8',
  });
  return { status: res.status, out: `${res.stdout}${res.stderr}` };
}

describe('pnpm content:lint', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'etoile-content-'));
  after(() => rmSync(tmp, { recursive: true, force: true }));

  it('passes on the real content (warnings only)', () => {
    const { status, out } = lint();
    assert.equal(status, 0, out);
    assert.match(out, /0 errors/);
    assert.match(out, /⚠ content\/coverages\.json/);
  });

  it('fails on broken content and says which file, where and why', () => {
    cpSync(join(root, 'content'), tmp, { recursive: true });
    const file = join(tmp, 'plays', 'offense', 'SG_MESH.json');
    const play = JSON.parse(readFileSync(file, 'utf8')) as {
      routes: Record<string, { route: string }>;
    };
    play.routes.SL!.route = 'DRAGG';
    writeFileSync(file, JSON.stringify(play));

    const { status, out } = lint(tmp);
    assert.equal(status, 1, out);
    assert.match(out, /✗ .*plays\/offense\/SG_MESH\.json/);
    assert.match(out, /routes\.SL\.route\s+unknown route "DRAGG"/);
    assert.match(out, /1 error/);
  });
});
