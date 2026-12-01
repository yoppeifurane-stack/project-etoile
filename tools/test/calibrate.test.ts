/**
 * Runs `tools/calibrate.ts` as a command with a small sample.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;

describe('pnpm calibrate', () => {
  it('prints the KPIs with their targets and the pass diagnostics', () => {
    const res = spawnSync(
      process.execPath,
      [
        join(root, 'tools', 'calibrate.ts'),
        '--n',
        '20',
        '--out',
        mkdtempSync(join(tmpdir(), 'etoile-cal-')),
      ],
      {
        cwd: root,
        encoding: 'utf8',
      },
    );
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
    assert.match(res.stdout, /in range: \d+ \/ 20/);
  });

  it('writes the report as Markdown and CSV', () => {
    const out = mkdtempSync(join(tmpdir(), 'etoile-cal-'));
    const res = spawnSync(
      process.execPath,
      [join(root, 'tools', 'calibrate.ts'), '--n', '4', '--seed', '5', '--out', out],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(res.status, 0, res.stderr);
    const csv = readFileSync(join(out, 'calibration-n4-s5.csv'), 'utf8');
    assert.match(csv, /^id,label,value,min,max,in_range\n/);
    assert.match(csv, /\npoints,points per team,/);
    assert.ok(existsSync(join(out, 'calibration-n4-s5.md')));
  });

  it('is the same for the same seed', () => {
    const out = mkdtempSync(join(tmpdir(), 'etoile-cal-'));
    const run = () =>
      spawnSync(
        process.execPath,
        [join(root, 'tools', 'calibrate.ts'), '--n', '5', '--seed', '3', '--out', out],
        { cwd: root, encoding: 'utf8' },
      ).stdout;
    assert.equal(run(), run());
  });
});
