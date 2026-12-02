/**
 * The M2 completion check helpers (T2-13, docs/09 M2 ②④).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { loadContent } from '../../packages/content/src/index.ts';
import { leagueRoster } from '../../packages/core/src/index.ts';
import { readContentDir } from '../lib/content-files.ts';
import {
  addLegendaries,
  emptyLegendaryCount,
  fullRarityPositions,
  GOLD_MARK,
  variantRoster,
  RARITY_ORDER,
  sampleBand,
  withinTwoSe,
} from '../lib/m2-check.ts';

const c = loadContent(readContentDir(join(new URL('../..', import.meta.url).pathname, 'content')));

describe('m2-check: ② Legendaries in the commentary', () => {
  it('counts each play once per Legendary, and the plays whose text has the gold line', () => {
    const play = (ids: string[], text: string) => ({
      abilities: ids.map((abilityId) => ({ playerId: 'P', abilityId, hook: 'THROW' as const })),
      text,
    });
    const plays = [
      play(['QB_MAESTRO', 'QB_MAESTRO', 'QB_PRECISION'], `${GOLD_MARK}…`),
      play(['QB_MAESTRO'], 'plain'),
      play(['QB_PRECISION'], 'plain'),
    ];
    const count = emptyLegendaryCount();
    addLegendaries(
      count,
      { plays } as unknown as Parameters<typeof addLegendaries>[1],
      new Set(['QB_MAESTRO']),
    );
    assert.deepEqual(count.fired, { QB_MAESTRO: 2 });
    assert.deepEqual(count.gold, { QB_MAESTRO: 1 });
  });

  it('the gold mark is in every ABILITY_LEGENDARY line and in no plain ABILITY line', () => {
    const t = c.commentary.templates as Readonly<Record<string, readonly string[]>>;
    const gold = t['ABILITY_LEGENDARY'] ?? [];
    assert.ok(gold.length > 0 && gold.every((s) => s.includes(GOLD_MARK)));
    assert.ok((t['ABILITY'] ?? []).every((s) => !s.includes(GOLD_MARK)));
  });
});

describe('m2-check: ④ starting abilities by band', () => {
  it('positions with every rarity hold a positive ability of each', () => {
    const full = fullRarityPositions(c.abilities);
    assert.ok(full.length > 0);
    for (const pos of full)
      for (const r of RARITY_ORDER)
        assert.ok(
          c.abilities.some(
            (a) => a.category === 'POSITIVE' && a.rarity === r && a.positions.includes(pos),
          ),
          `${pos} ${r}`,
        );
  });

  it('a band sample: the shares add up to 1, no Elite or Legendary below 55, the targets come from content', () => {
    const b = sampleBand(c, 50, 300, 1n);
    assert.equal(b.targetMean, 0.5);
    assert.equal(b.targetRed, c.generation.abilities.red.rate);
    assert.equal(b.shares.ELITE + b.shares.LEGENDARY, 0);
    const sum = RARITY_ORDER.reduce((s, r) => s + b.shares[r], 0);
    assert.ok(Math.abs(sum - 1) < 1e-9);
    assert.deepEqual(sampleBand(c, 50, 50, 1n), sampleBand(c, 50, 50, 1n));
    assert.equal(sampleBand(c, 80, 20, 1n).targetRed, c.generation.abilities.red.highRate);
  });

  it('within two standard errors', () => {
    assert.ok(withinTwoSe(0.5, 0.5, 100));
    assert.ok(withinTwoSe(0.59, 0.5, 100));
    assert.ok(!withinTwoSe(0.61, 0.5, 100));
  });
});

describe('m2-check: league variants (where a KPI gap comes from)', () => {
  const team = leagueRoster(c.league.teams[0]!, 5n, c.positions, c);
  it('asIs keeps the abilities and starts the chemistry; noAbilities drops the abilities; bare drops both', () => {
    assert.ok(team.players.some((p) => p.abilities.length > 0));
    const asIs = variantRoster(team, 'asIs', c);
    assert.deepEqual(asIs.players, team.players);
    assert.ok(asIs.chemistry && Object.keys(asIs.chemistry).length > 0);
    const none = variantRoster(team, 'noAbilities', c);
    assert.ok(none.players.every((p) => p.abilities.length === 0));
    assert.deepEqual(none.chemistry, asIs.chemistry);
    const bare = variantRoster(team, 'bare', c);
    assert.ok(bare.players.every((p) => p.abilities.length === 0));
    assert.equal(bare.chemistry, undefined);
  });

  it('seasonEnd takes the chemistry it is given', () => {
    const end = { x: 90 };
    assert.deepEqual(variantRoster(team, 'seasonEnd', c, end).chemistry, end);
    assert.throws(() => variantRoster(team, 'seasonEnd', c));
  });
});
