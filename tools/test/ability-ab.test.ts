/**
 * `pnpm ability-ab` and its helpers (T2-10).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadContent } from '../../packages/content/src/index.ts';
import { standardTeam } from '../../packages/engine/src/index.ts';
import { holdersFor, offenseSucceeded, pairedDiff, prepared, shadowOf } from '../lib/ability-ab.ts';
import { readContentDir } from '../lib/content-files.ts';

const root = new URL('../../', import.meta.url).pathname;
const c = loadContent(readContentDir(join(root, 'content')));
const def = (id: string) => c.abilities.find((a) => a.id === id)!;

describe('helpers', () => {
  it('the starter of the first position holds it; combos go to two starters', () => {
    const t = standardTeam('T');
    assert.deepEqual(
      holdersFor(def('WR_BURNER'), c.abilities, t).map((h) => h.playerId),
      ['T-WR1'],
    );
    assert.deepEqual(
      holdersFor(def('CMB_SACK_PARTY'), c.abilities, t).map((h) => h.playerId),
      ['T-DE1', 'T-DE2'],
    );
    assert.deepEqual(
      holdersFor(def('CMB_IRON_CURTAIN'), c.abilities, t).map((h) => h.playerId),
      ['T-OT1', 'T-OG1'],
    );
  });

  it('prepared: abilities, a boost within 99, and pair chemistry', () => {
    const t = prepared(
      standardTeam('T'),
      [{ playerId: 'T-QB1', abilities: ['QB_CANNON'] }],
      { playerId: 'T-QB1', points: 35 },
      ['T-QB1', 'T-WR1'],
    );
    const qb = t.players.find((p) => p.id === 'T-QB1')!;
    assert.deepEqual(qb.abilities, ['QB_CANNON']);
    assert.equal(qb.attrs.THP, 99);
    assert.equal(t.chemistry!['T-QB1|T-WR1'], 100);
  });

  it('paired differences', () => {
    const d = pairedDiff([1, 2, 3, 4], [2, 3, 4, 5]);
    assert.equal(d.mean, 1);
    assert.equal(d.se, 0);
  });

  it('a shadow keeps hooks, conditions and limits but does nothing', () => {
    const s = shadowOf(def('QB_MAESTRO'));
    assert.deepEqual(s.hooks, def('QB_MAESTRO').hooks);
    assert.ok(s.effects.every((e) => e.op === 'GRANT_OPTION' && e.option === 'AB_SHADOW'));
    assert.deepEqual(s.effects[3]!.limits, { perDrive: 1 });
  });

  it('success: 40% / 60% / all of the distance; turnovers fail; kicks by the result', () => {
    const play = (over: Record<string, unknown>, result: Record<string, unknown>) =>
      ({
        kind: 'RUN',
        down: 1,
        distance: 10,
        ...over,
        result: { type: 'RUN', yards: 0, ...result },
      }) as unknown as Parameters<typeof offenseSucceeded>[0];
    assert.equal(offenseSucceeded(play({}, { yards: 4 })), true);
    assert.equal(offenseSucceeded(play({ down: 2 }, { yards: 5 })), false);
    assert.equal(offenseSucceeded(play({ down: 3, distance: 2 }, { yards: 2 })), true);
    assert.equal(offenseSucceeded(play({}, { yards: 20, turnover: 'FUMBLE' })), false);
    assert.equal(offenseSucceeded(play({ kind: 'FIELD_GOAL' }, { type: 'FG_GOOD' })), true);
    assert.equal(offenseSucceeded(play({ kind: 'KICKOFF' }, { type: 'KICK_RETURN' })), null);
  });
});

describe('pnpm ability-ab', () => {
  it('prints the value of an ability and writes the report', () => {
    const out = mkdtempSync(join(tmpdir(), 'etoile-ab-'));
    const res = spawnSync(
      process.execPath,
      [join(root, 'tools', 'ability-ab.ts'), 'QB_CANNON', '--n', '6', '--out', out],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /^QB_CANNON\s+RARE/m);
    assert.match(res.stdout, /Δsucc%/);
    assert.ok(existsSync(join(out, 'ability-ab.md')));
  });
});
