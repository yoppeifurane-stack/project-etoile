/**
 * `pnpm ovr-vs-ability` and its helpers (docs/05 §4.2, T2-12).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadContent } from '../../packages/content/src/index.ts';
import { standardTeam } from '../../packages/engine/src/index.ts';
import { compareOvrAbility, flipVerdict, sideOf, withScheme } from '../lib/ovr-vs-ability.ts';
import { readContentDir } from '../lib/content-files.ts';

const root = new URL('../../', import.meta.url).pathname;
const c = loadContent(readContentDir(join(root, 'content')));
const def = (id: string) => c.abilities.find((a) => a.id === id)!;

describe('helpers', () => {
  it('the side follows the ability’s position', () => {
    assert.equal(sideOf(def('OL_WALL')), 'offense');
    assert.equal(sideOf(def('CB_SHUTDOWN')), 'defense');
  });

  it('a scheme changes only its side of the game plan', () => {
    const t = withScheme(standardTeam('T'), 'offense', 'AIR_RAID');
    assert.equal(t.plan!.passRatio, 65);
    assert.equal(t.plan!.deepShots, 'HIGH');
    assert.equal(t.defensePlan, standardTeam('T').defensePlan);
    const d = withScheme(standardTeam('T'), 'defense', 'ZONE');
    assert.equal(d.defensePlan!.coverageLean, 'ZONE');
    assert.throws(() => withScheme(standardTeam('T'), 'offense', 'ZONE'), /unknown/);
  });

  it('flip verdicts', () => {
    const m = (mean: number, se: number) => ({ margin: { mean, se } });
    assert.equal(flipVerdict([m(2, 0.5), m(-2, 0.5)]), 'clear flip');
    assert.equal(flipVerdict([m(2, 0.5), m(-0.2, 0.5)]), 'flip');
    assert.equal(flipVerdict([m(2, 0.5), m(1, 0.5)]), 'elite');
    assert.equal(flipVerdict([m(-2, 0.5), m(-1, 0.5)]), 'ovr');
  });

  it('compares the two versions on the same seeds', () => {
    const r = compareOvrAbility(c, 'OL_WALL', 'AIR_RAID', 2, 1n);
    assert.equal(r.ovr80.margins.length, 2);
    assert.equal(r.ovr80.triggers, 0);
    assert.ok(r.elite75.triggers > 0);
    assert.throws(() => compareOvrAbility(c, 'RED_GLASS', 'BALANCED', 1, 1n), /not a positive/);
  });
});

describe('pnpm ovr-vs-ability', () => {
  it('prints each scheme and the verdict, and writes the report', () => {
    const out = mkdtempSync(join(tmpdir(), 'etoile-ova-'));
    const res = spawnSync(
      process.execPath,
      [join(root, 'tools', 'ovr-vs-ability.ts'), 'OL_WALL', '--n', '2', '--out', out],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /^OL_WALL\s+AIR_RAID/m);
    assert.match(res.stdout, /verdict/);
    assert.ok(existsSync(join(out, 'ovr-vs-ability.md')));
  });
});
