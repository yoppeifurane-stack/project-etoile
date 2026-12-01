/**
 * Play styles (docs/04 §6.1, T2-02).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ATTR_CODES, flatAttrs, standardTeam, type PlayerSnapshot } from '@etoile/engine';
import { archetype } from '../../src/index.ts';
import { content } from '../support/content.ts';

const c = content();
const std = standardTeam('T');
const player = (
  position: PlayerSnapshot['position'],
  over: Record<string, number> = {},
): PlayerSnapshot => ({
  ...std.players.find((p) => p.position === position)!,
  attrs: { ...flatAttrs(70), ...over },
});
const style = (position: PlayerSnapshot['position'], over: Record<string, number> = {}) =>
  archetype(player(position, over), c).id;

describe('play styles (docs/04 §6.1)', () => {
  it('every style of docs/04 §6.1 exists; template keys are display stats or attributes', () => {
    const ids = Object.values(c.archetypes.groups).flatMap((g) => g.archetypes.map((a) => a.id));
    for (const id of [
      'QB_POCKET',
      'QB_GUNSLINGER',
      'QB_FIELD_GENERAL',
      'QB_SCRAMBLER',
      'QB_BALANCED',
      'RB_POWER',
      'RB_ELUSIVE',
      'RB_RECEIVING',
      'RB_WORKHORSE',
      'WR_SPEED_STAR',
      'WR_POSSESSION',
      'WR_POWER',
      'WR_ROUTE_RUNNER',
      'WR_SLOT',
      'TE_BLOCKING',
      'TE_RECEIVING',
      'TE_VERTICAL',
      'TE_HYBRID',
      'OL_PASS_PRO',
      'OL_ROAD_GRADER',
      'OL_ZONE',
      'DL_SPEED_RUSHER',
      'DL_POWER_RUSHER',
      'DL_RUN_STUFFER',
      'DL_DISRUPTOR',
      'LB_RUN_STOPPER',
      'LB_COVERAGE',
      'LB_EDGE',
      'LB_MIKE',
      'CB_MAN',
      'CB_ZONE',
      'CB_SLOT',
      'S_CENTER_FIELD',
      'S_BOX',
      'S_HYBRID',
      'K_POWER',
      'K_ACCURATE',
    ])
      assert.ok(ids.includes(id), id);
    const codes = new Set<string>(ATTR_CODES);
    for (const [g, v] of Object.entries(c.archetypes.groups)) {
      const stats = new Set(c.ratings.displayStats[g]!.map((s) => s.key));
      for (const a of v.archetypes)
        for (const k of Object.keys(a.template))
          assert.ok(stats.has(k) || codes.has(k), `${g} ${a.id} ${k}`);
    }
  });

  it('a flat profile gets the neutral style', () => {
    assert.equal(style('QB'), 'QB_BALANCED');
    assert.equal(style('TE'), 'TE_HYBRID');
  });

  it('QBs: arm and deep accuracy, legs, reading', () => {
    assert.equal(style('QB', { THP: 95, DAC: 92 }), 'QB_GUNSLINGER');
    assert.equal(style('QB', { SPD: 95, ACC: 92, AGI: 92, TOR: 90 }), 'QB_SCRAMBLER');
    assert.equal(style('QB', { RDP: 95, DEC: 95, AWR: 92, PAC: 90 }), 'QB_FIELD_GENERAL');
    assert.equal(
      style('QB', { SAC: 92, MAC: 92, TUP: 92, PKT: 92, SPD: 50, ACC: 50, AGI: 50, TOR: 50 }),
      'QB_POCKET',
    );
  });

  it('other positions', () => {
    assert.equal(style('WR', { SPD: 97, ACC: 95 }), 'WR_SPEED_STAR');
    assert.equal(style('WR', { CIT: 95, JMP: 95, RLS: 90, STR: 85 }), 'WR_POWER');
    assert.equal(style('RB', { BTK: 95, STR: 92 }), 'RB_POWER');
    assert.equal(style('DE', { FMV: 95, AGI: 90, ACC: 92, SPD: 90 }), 'DL_SPEED_RUSHER');
    assert.equal(style('CB', { MCV: 95, PRS: 95 }), 'CB_MAN');
    assert.equal(style('S', { SPD: 92, PUR: 92, ZCV: 92 }), 'S_CENTER_FIELD');
    assert.equal(style('K', { KPW: 95 }), 'K_POWER');
  });

  it('gives the Japanese name and the similarity', () => {
    const a = archetype(player('QB', { THP: 95, DAC: 92 }), c);
    assert.equal(a.ja, 'ロングパス型');
    assert.ok(a.similarity > 0.5 && a.similarity <= 1);
  });
});
