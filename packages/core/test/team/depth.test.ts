import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { content } from '../support/content.ts';
import { hash64 } from '@etoile/engine';
import { leagueRoster } from '../../src/league/roster.ts';
import { ALL_SLOTS, autoDepth, completeDepth, depthIssues, DEPTH_GROUPS, slotScore } from '../../src/team/depth.ts';

const c = content();
const team = leagueRoster(c.league.teams[0]!, hash64(3n, 'roster', 'x'), c.positions, c);

describe('depth chart (docs/06 §4.2, T3-06)', () => {
  it('the automatic chart fills every slot, distinct starters per group, best first', () => {
    const d = autoDepth(team, c);
    assert.deepEqual(
      depthIssues(team, d).filter((i) => i.kind !== 'LOW_FIT'),
      [],
    );
    for (const group of DEPTH_GROUPS) {
      const starters = group.map((s) => d[s]![0]!);
      assert.equal(new Set(starters).size, group.length, group.join());
      const scores = starters.map((id, k) =>
        slotScore(
          team.players.find((p) => p.id === id)!,
          group[k]!,
          c,
        ),
      );
      assert.deepEqual(
        scores,
        [...scores].sort((a, b) => b - a),
        group.join(),
      );
    }
    // The QB slot holds the QBs, best first.
    const qbs = d.QB!.map((id) => team.players.find((p) => p.id === id)!);
    assert.equal(qbs[0]!.position, 'QB');
    assert.deepEqual(autoDepth(team, c), d);
  });

  it('flags empty slots, unknown players, a double start and out-of-position starters', () => {
    const d = autoDepth(team, c);
    const wr = d.X![0]!;
    const ol = d.LT![0]!;
    const issues = depthIssues(team, { ...d, QB: [], Z: [wr], SL: ['nobody'], CB1: [ol] });
    const kinds = issues.map((i) => i.kind).sort();
    assert.ok(kinds.includes('EMPTY'));
    assert.ok(issues.some((i) => i.kind === 'EMPTY' && i.slot === 'QB'));
    assert.ok(issues.some((i) => i.kind === 'EMPTY' && i.slot === 'SL'));
    assert.ok(issues.some((i) => i.kind === 'UNKNOWN_PLAYER' && i.player === 'nobody'));
    assert.ok(issues.some((i) => i.kind === 'DOUBLE_START' && i.player === wr));
    assert.ok(issues.some((i) => i.kind === 'LOW_FIT' && i.slot === 'CB1' && i.player === ol));
  });

  it('completeDepth keeps the chart, fills empty slots, and finds a fill-in when nobody fits (docs/02 §9.1)', () => {
    const d = autoDepth(team, c);
    const noP = team.players.filter((p) => p.position !== 'P');
    const kept = { ...d, K: [], C: ['nobody', ...(d.C ?? [])] };
    const full = completeDepth({ ...team, players: noP, depth: kept }, c);
    for (const slot of ALL_SLOTS) assert.ok((full[slot] ?? []).length > 0, slot);
    assert.deepEqual(full.QB, d.QB);
    assert.deepEqual(full.C, d.C);
    assert.deepEqual(full.K, d.K);
    // No punter on the team: the best by the punter's score kicks.
    assert.ok(noP.some((p) => p.id === full.P![0]));
    // A full chart is left as it is.
    const own = completeDepth(team, c);
    for (const slot of ALL_SLOTS) if (team.depth[slot]?.length) assert.deepEqual(own[slot], team.depth[slot], slot);
  });
});

