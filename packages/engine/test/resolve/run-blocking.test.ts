/**
 * Run blocking: box count, numbers, assignments and block battles (docs/03 §7.2–7.3, T1-12).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DefSlot, OffSlot } from '@etoile/content';
import {
  FactorLog,
  createRng,
  defenseSlots,
  dmath,
  gapPosition,
  lineup,
  offenseSlots,
  runBlocking,
  standardTeam,
  strongSide,
  type RunBlockInput,
} from '../../src/index.ts';
import { formulaContent } from '../support/content.ts';

const { pack, balance } = formulaContent();
const play = (id: string) => pack.offPlays.find((p) => p.id === id)!;
const call = (id: string) => pack.defCalls.find((c) => c.id === id)!;
const formation = (id: string) => pack.formations.find((f) => f.id === id)!;
const home = standardTeam('HOME');
const away = standardTeam('AWAY');
const B = balance.runBlock;

function input(playId: string, callId: string, seed = 1n, over: Partial<RunBlockInput> = {}) {
  const p = play(playId);
  const c = call(callId);
  const f = formation(p.formation);
  const front = pack.fronts.find((x) => x.id === c.front)!;
  return {
    balance,
    rng: createRng(seed, 'run-block-test'),
    situation: { offenseHome: false, clutch: false, neutral: true },
    mods: [],
    offense: lineup(home, offenseSlots(f, p.personnel)),
    defense: lineup(away, defenseSlots(front)),
    alignment: f.variants[p.personnel]!,
    play: p,
    call: c,
    front,
    coverage: pack.coverages.find((x) => x.id === c.coverage)!,
    concept: pack.runConcepts.find((x) => x.id === p.run!.concept)!,
    ...over,
  } satisfies RunBlockInput;
}
const block = (playId: string, callId: string, seed = 1n, over: Partial<RunBlockInput> = {}) =>
  runBlocking(input(playId, callId, seed, over));

const RUNS = pack.offPlays.filter((p) => p.kind === 'RUN' && p.run!.concept !== 'SNEAK');

describe('strong side and gap positions (docs/03 §4.3)', () => {
  it('the side with more inline tight ends; a tie or none is the right', () => {
    assert.equal(strongSide(formation('I_FORM').variants['21']!), 'R');
    assert.equal(strongSide(formation('PISTOL').variants['11']!), 'L');
    assert.equal(strongSide(formation('SINGLEBACK').variants['12']!), 'R');
    assert.equal(strongSide(formation('GOAL_LINE').variants['13']!), 'R');
    assert.equal(strongSide(formation('TRIPS').variants['11']!), 'R');
  });

  it('gaps are −4 … +4 from the left; the strong side decides the sign', () => {
    assert.equal(gapPosition({ side: 'STRONG', gap: 'A' }, 'R'), 1);
    assert.equal(gapPosition({ side: 'WEAK', gap: 'EDGE' }, 'R'), -4);
    assert.equal(gapPosition({ side: 'STRONG', gap: 'C' }, 'L'), -3);
    assert.equal(gapPosition({ side: 'WEAK', gap: 'B' }, 'L'), 2);
  });
});

describe('box and numbers (docs/03 §7.2)', () => {
  it('front box, +1 for single-high or zero shells, + rushers from outside the box', () => {
    assert.equal(block('I_FORM_IZ', 'NICKEL_C2').box.length, 6);
    assert.equal(block('I_FORM_IZ', 'NICKEL_C3').box.length, 7);
    assert.equal(block('I_FORM_IZ', 'NICKEL_C0_BLITZ').box.length, 7);
    assert.equal(block('I_FORM_IZ', 'NICKEL_FZ3').box.length, 8, 'CB3 blitzes from outside');
    assert.equal(block('I_FORM_IZ', 'BASE43_C4').box.length, 7);
    assert.ok(block('I_FORM_IZ', 'NICKEL_C3').box.some((d) => d.slot === 'SS'));
  });

  it('blockers: five linemen, inline tight ends and a fullback', () => {
    const iz = block('I_FORM_IZ', 'NICKEL_C2');
    assert.deepEqual([...iz.blockers].sort(), ['C', 'FB', 'LG', 'LT', 'RG', 'RT', 'Y']);
    assert.equal(iz.numbers, 7 - 6);
    assert.equal(block('SB12_IZ', 'NICKEL_C3').blockers.length, 7);
    assert.equal(block('SG_IZ', 'NICKEL_C3').blockers.length, 6);
  });

  it('every box defender has a gap; box defenders without a fit fill the open gaps', () => {
    for (const p of RUNS)
      for (const c of pack.defCalls) {
        const r = block(p.id, c.id);
        for (const d of r.box) assert.ok(Math.abs(d.pos) >= 1 && Math.abs(d.pos) <= 4, `${d.slot}`);
      }
    const ss = block('I_FORM_IZ', 'NICKEL_C3').box.find((d) => d.slot === 'SS')!;
    assert.equal(ss.pos, 4, 'Nickel has no strong EDGE fit: the safety takes it');
  });
});

describe('assignments (docs/03 §7.2)', () => {
  it('each box defender is blocked once or unblocked; nobody blocks two men', () => {
    for (const p of RUNS)
      for (const c of pack.defCalls) {
        const r = block(p.id, c.id, 3n);
        const seen = new Map<DefSlot, number>();
        for (const b of r.blocks) seen.set(b.defender, (seen.get(b.defender) ?? 0) + 1);
        for (const u of r.unblocked) seen.set(u.slot, (seen.get(u.slot) ?? 0) + 1);
        for (const d of r.box) assert.equal(seen.get(d.slot), 1, `${p.id} × ${c.id}: ${d.slot}`);
        assert.equal(seen.size, r.box.length);
        // A blocker is in one block, except a climber (a double team, then the climb block).
        const uses = new Map<OffSlot, number>();
        for (const b of r.blocks) for (const o of b.blockers) uses.set(o, (uses.get(o) ?? 0) + 1);
        for (const [o, n] of uses) {
          const climbed = r.blocks.some((b) => b.kind === 'CLIMB' && b.blockers[0] === o);
          assert.ok(n === 1 || (n === 2 && climbed), `${p.id} × ${c.id}: ${o} used ${n}×`);
        }
      }
  });

  it('defensive linemen are blocked first', () => {
    for (const c of pack.defCalls) {
      const r = block('I_FORM_IZ', c.id);
      const dl = r.box.filter((d) => d.level === 1).map((d) => d.slot);
      assert.ok(
        dl.every((s) => !r.unblocked.some((u) => u.slot === s)),
        c.id,
      );
    }
  });

  it('with the numbers, nobody is left unblocked against a light box except after a failed climb (§6.11)', () => {
    for (let i = 0; i < 200; i++) {
      const power = block('I_FORM_POWER', 'NICKEL_C2', BigInt(i));
      assert.ok(power.numbers >= 1);
      assert.equal(power.unblocked.length, 0, 'Power');
      const iz = block('I_FORM_IZ', 'NICKEL_C2', BigInt(i));
      const failed = iz.climbs.filter((c) => !c.success).length;
      assert.ok(iz.unblocked.length <= failed, 'Inside Zone');
      for (const u of iz.unblocked) assert.equal(u.level, 2);
    }
  });

  it('a heavier box than blockers leaves someone unblocked', () => {
    const r = block('SG_IZ', 'NICKEL_FZ3');
    assert.ok(r.numbers < 0);
    assert.ok(r.unblocked.length >= -r.numbers);
  });

  it('Power: the backside guard pulls and leads at the point of attack', () => {
    const r = block('I_FORM_POWER', 'BASE43_C2');
    const lead = r.blocks.filter((b) => b.kind === 'LEAD').flatMap((b) => b.blockers);
    assert.ok(lead.includes('LG'), 'strong side is right, so the left guard pulls');
    assert.ok(lead.includes('FB'));
  });

  it('Counter goes weak: the guard and tackle away from it (the strong side) pull', () => {
    const r = block('SB12_COUNTER', 'BASE34_C3');
    assert.ok(r.poa < 0, 'strong side is right, the counter goes left');
    const lead = r.blocks.filter((b) => b.kind === 'LEAD').flatMap((b) => b.blockers);
    assert.ok(lead.includes('RG') && lead.includes('RT'), lead.join(','));
  });

  it('Zone: free linemen double a defensive lineman and may climb to a linebacker', () => {
    let climbs = 0;
    let tries = 0;
    for (let i = 0; i < 300; i++) {
      const log = new FactorLog();
      const r = block('SB12_IZ', 'BASE43_C2', BigInt(i), { flog: log });
      assert.ok(r.blocks.some((b) => b.kind === 'DOUBLE' && b.blockers.length === 2));
      const checks = log.entries.filter((e) => e.check === 'climb');
      tries += checks.length;
      climbs += r.blocks.filter((b) => b.kind === 'CLIMB').length;
      for (const e of checks) {
        assert.ok(Math.abs(e.value - dmath.sigmoid(B.climbBase)) < 1e-12);
        assert.deepEqual(
          e.factors.map((f) => f.key),
          ['climb.skill'],
        );
      }
    }
    assert.ok(tries > 0);
    const rate = climbs / tries;
    assert.ok(Math.abs(rate - dmath.sigmoid(B.climbBase)) < 0.06, `climb ${rate}`);
  });

  it('a QB sneak has no block battles here (docs/03 §7.8, T1-13)', () => {
    const r = block('GL_SNEAK', 'GL_C0');
    assert.equal(r.blocks.length, 0);
    assert.ok(r.box.length > 0);
  });
});

describe('block battles (docs/03 §7.3)', () => {
  it('runBlock = base + k (block − shed) + double team; recorded with its factors', () => {
    const log = new FactorLog();
    const r = block('SB12_IZ', 'BASE43_C2', 5n, { flog: log });
    const battles = log.entries.filter((e) => e.check === 'runBlock');
    assert.equal(battles.length, r.blocks.length);
    for (const [i, b] of r.blocks.entries()) {
      const e = battles[i]!;
      const double = b.kind === 'DOUBLE';
      // Standard roster: every rating 70, so block − shed = 0.
      const want = dmath.sigmoid(B.base + (double ? B.doubleTeam : 0));
      assert.ok(Math.abs(e.value - want) < 1e-12, `${b.kind}`);
      assert.deepEqual(
        e.factors.map((f) => f.key),
        double ? ['runBlock.matchup', 'runBlock.doubleTeam'] : ['runBlock.matchup'],
      );
    }
  });

  it('wins follow the probability', () => {
    let won = 0;
    let n = 0;
    for (let i = 0; i < 400; i++) {
      for (const b of block('SG_IZ', 'NICKEL_C3', BigInt(i)).blocks) {
        if (b.kind !== 'BASE') continue;
        n++;
        if (b.won) won++;
      }
    }
    assert.ok(Math.abs(won / n - dmath.sigmoid(B.base)) < 0.03, `${won / n}`);
  });

  it('better run blockers win more', () => {
    const strong = {
      ...home,
      players: home.players.map((p) =>
        ['OT', 'OG', 'C'].includes(p.position)
          ? { ...p, attrs: { ...p.attrs, RBF: 90, RBP: 90 } }
          : p,
      ),
    };
    const rate = (team: typeof home) => {
      let won = 0;
      let n = 0;
      for (let i = 0; i < 300; i++) {
        const base = input('SB12_IZ', 'BASE43_C3', BigInt(i));
        const p = play('SB12_IZ');
        const r = runBlocking({
          ...base,
          offense: lineup(team, offenseSlots(formation(p.formation), p.personnel)),
        });
        for (const b of r.blocks) {
          n++;
          if (b.won) won++;
        }
      }
      return won / n;
    };
    const [a, b] = [rate(strong), rate(home)];
    assert.ok(a > b + 0.06, `${a} vs ${b}`); // climbs and lead blocks use IMB, unchanged here
  });

  it('a draw adds drawMax × pass expectation to blocks on defensive linemen', () => {
    const log = new FactorLog();
    const r = block('SB11_DRAW', 'NICKEL_C3', 2n, { flog: log, passExpectation: 0.5 });
    const battles = log.entries.filter((e) => e.check === 'runBlock');
    for (const [i, b] of r.blocks.entries()) {
      const draw = battles[i]!.factors.find((f) => f.key === 'runBlock.draw');
      const onDl = r.box.find((d) => d.slot === b.defender)!.level === 1;
      if (onDl) assert.ok(draw && Math.abs(draw.logit - B.drawMax * 0.5) < 1e-12);
      else assert.equal(draw, undefined);
    }
    const none = new FactorLog();
    block('SB11_DRAW', 'NICKEL_C3', 2n, { flog: none });
    assert.ok(!none.entries.some((e) => e.factors.some((f) => f.key === 'runBlock.draw')));
  });

  it('the defense read: expectK × (pass expectation − expectCenter) on every block; none without one', () => {
    const log = new FactorLog();
    const r = block('I_FORM_POWER', 'BASE43_C3', 2n, { flog: log, passExpectation: 0.2 });
    const battles = log.entries.filter((e) => e.check === 'runBlock');
    assert.equal(battles.length, r.blocks.length);
    for (const b of battles) {
      const read = b.factors.find((f) => f.key === 'runBlock.read');
      assert.ok(read && Math.abs(read.logit - B.expectK * (0.2 - B.expectCenter)) < 1e-12);
    }
    const none = new FactorLog();
    block('I_FORM_POWER', 'BASE43_C3', 2n, { flog: none });
    assert.ok(!none.entries.some((e) => e.factors.some((f) => f.key === 'runBlock.read')));
  });

  it('the same seed gives the same blocking', () => {
    assert.deepEqual(
      block('I_FORM_POWER', 'BASE43_C3', 9n),
      block('I_FORM_POWER', 'BASE43_C3', 9n),
    );
  });
});
