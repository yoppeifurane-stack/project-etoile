/**
 * The behavioural operations (docs/03 §5.4, T2-04): REROLL, SHIFT_ATTENTION, FORCE_ASSIGNMENT
 * and TRIGGER_EVENT inside the resolvers.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assignProtection,
  attentionShare,
  createRng,
  defenseSlots,
  lineup,
  offenseSlots,
  rerollMode,
  resolveCatch,
  rollCheck,
  standardTeam,
  yacChain,
  type ActiveModifier,
  type Modifier,
} from '../../src/index.ts';
import { formulaContent } from '../support/content.ts';

const { pack, balance } = formulaContent();
const home = standardTeam('HOME');
const away = standardTeam('AWAY');
const pl = (team: typeof home, id: string) => team.players.find((p) => p.id === id)!;
const wr = pl(home, 'HOME-WR1');
const cb = pl(away, 'AWAY-CB1');
const situation = { offenseHome: true, clutch: false, neutral: true };
const mod = (
  playerId: string,
  modifier: Modifier,
  hook: ActiveModifier['hook'] = 'CATCH',
): ActiveModifier => ({
  playerId,
  abilityId: `T_${modifier.op}`,
  hook,
  modifier,
});

describe('REROLL (docs/03 §5.4)', () => {
  it('advantage: 1 − (1 − p)²; disadvantage: p²', () => {
    const rate = (mode: 'ADVANTAGE' | 'DISADVANTAGE' | null) => {
      const rng = createRng(1n, 'r');
      let n = 0;
      for (let i = 0; i < 20000; i++) if (rollCheck(rng, 0.6, mode)) n++;
      return n / 20000;
    };
    assert.ok(Math.abs(rate('ADVANTAGE') - 0.84) < 0.01);
    assert.ok(Math.abs(rate('DISADVANTAGE') - 0.36) < 0.01);
    assert.ok(Math.abs(rate(null) - 0.6) < 0.01);
  });

  it('without a reroll the rng is used exactly once', () => {
    const a = createRng(3n, 'x');
    const b = createRng(3n, 'x');
    rollCheck(a, 0.5, null);
    b.next();
    assert.equal(a.next(), b.next());
  });

  it('the net of advantages and disadvantages; STRIP counts on strip and fumble; by player', () => {
    const adv = mod('A', { op: 'REROLL', check: 'catch', mode: 'ADVANTAGE' });
    const dis = mod('B', { op: 'REROLL', check: 'catch', mode: 'DISADVANTAGE' });
    assert.equal(rerollMode([adv], 'catch'), 'ADVANTAGE');
    assert.equal(rerollMode([adv, dis], 'catch'), null);
    assert.equal(rerollMode([adv, dis], 'catch', ['B']), 'DISADVANTAGE');
    assert.equal(rerollMode([adv], 'tackle'), null);
    const strip = mod('C', { op: 'TRIGGER_EVENT', event: 'STRIP' });
    assert.equal(rerollMode([strip], 'strip'), 'ADVANTAGE');
    assert.equal(rerollMode([strip], 'fumble'), 'ADVANTAGE');
    assert.equal(rerollMode([strip], 'catch'), null);
  });

  it('a receiver with advantage on the catch completes more', () => {
    const rate = (mods: ActiveModifier[]) => {
      let n = 0;
      for (let i = 0; i < 6000; i++)
        if (
          resolveCatch({
            q: 0.2,
            sepCatch: 1.5,
            receiver: wr,
            receiverSlot: 'X',
            defender: cb,
            defenderSlot: 'CB1',
            balance,
            rng: createRng(BigInt(i), 'c'),
            situation,
            mods,
          }) === 'COMPLETE'
        )
          n++;
      return n / 6000;
    };
    const plain = rate([]);
    const sure = rate([mod(wr.id, { op: 'REROLL', check: 'catch', mode: 'ADVANTAGE' })]);
    assert.ok(sure > plain + 0.05, `${sure} vs ${plain}`);
  });
});

describe('SHIFT_ATTENTION (docs/03 §5.4)', () => {
  const d = { resp: new Map([['MD', 1]]) as Map<never, number>, player: cb };
  const t = (slot: string, playerId: string, routeClass: string) => ({
    slot,
    cell: 'MD' as never,
    readyTime: 1,
    playerId,
    routeClass,
  });
  const a = t('X', 'HOME-WR1', 'DEEP');
  const b = t('Z', 'HOME-WR2', 'SHORT');

  it('without abilities, 1 / k', () => {
    assert.equal(attentionShare(d, a, [a, b], balance), 0.5);
    assert.equal(attentionShare(d, a, [a, b], balance, []), 0.5);
  });

  it('a decoy (SELF) draws the defender toward him; a defender leaning DEEP watches deep routes', () => {
    const decoy = [
      mod('HOME-WR1', { op: 'SHIFT_ATTENTION', target: 'SELF', value: 1 }, 'ROUTE_SEP'),
    ];
    assert.ok(Math.abs(attentionShare(d, a, [a, b], balance, decoy) - 2 / 3) < 1e-12);
    assert.ok(Math.abs(attentionShare(d, b, [a, b], balance, decoy) - 1 / 3) < 1e-12);
    const deep = [mod(cb.id, { op: 'SHIFT_ATTENTION', target: 'DEEP', value: 0.5 }, 'ROUTE_SEP')];
    assert.ok(Math.abs(attentionShare(d, a, [a, b], balance, deep) - 0.6) < 1e-12);
  });
});

describe('FORCE_ASSIGNMENT CHIP (docs/03 §5.4)', () => {
  it('a back who stayed in and has nobody to pick up chips the rusher holding it', () => {
    // A play and call where a back stays in with nobody to pick up.
    let found = false;
    for (const p of pack.offPlays.filter((x) => x.kind === 'PASS'))
      for (const c of pack.defCalls) {
        if (found) break;
        const f = pack.fronts.find((x) => x.id === c.front)!;
        const fm = pack.formations.find((x) => x.id === p.formation)!;
        if (!fm.variants[p.personnel]) continue;
        const scene = {
          play: p,
          call: c,
          front: f,
          offense: lineup(home, offenseSlots(fm, p.personnel)),
          defense: lineup(away, defenseSlots(f)),
        };
        const base = assignProtection(scene);
        const spare = base.stayIn.length - base.pickups.length;
        const target = base.blocks.find((b) => b.blockers.length === 1);
        if (spare <= 0 || !target) continue;
        const rusherId = scene.defense[target.rusher]!.id;
        const chipped = assignProtection({
          ...scene,
          mods: [mod(rusherId, { op: 'FORCE_ASSIGNMENT', rule: 'CHIP' }, 'PASS_RUSH')],
        });
        const b = chipped.blocks.find((x) => x.rusher === target.rusher)!;
        assert.equal(b.blockers.length, 2, `${p.id} vs ${c.id}`);
        assert.ok(base.stayIn.includes(b.blockers[1]!));
        found = true;
      }
    assert.ok(found, 'some play keeps a spare back in');
  });
});

describe('TRIGGER_EVENT BREAKAWAY (docs/03 §5.4)', () => {
  it('beating one tackle is enough to break away', () => {
    const lb = pl(away, 'AWAY-ILB1');
    const s1 = pl(away, 'AWAY-S1');
    const route = pack.routes.find((r) => r.id === 'SLANT')!;
    const chain = (mods: ActiveModifier[], seed: bigint) =>
      yacChain({
        carrier: wr,
        carrierSlot: 'X',
        sepCatch: 1,
        q: 0.35,
        route,
        tacklers: [
          { player: cb, slot: 'CB1' },
          { player: lb, slot: 'MLB' },
          { player: s1, slot: 'FS' },
        ],
        balance,
        rng: createRng(seed, 'y'),
        situation,
        mods,
      });
    const event = [mod(wr.id, { op: 'TRIGGER_EVENT', event: 'BREAKAWAY' }, 'YAC')];
    let plain = 0;
    let fast = 0;
    for (let i = 0n; i < 3000n; i++) {
      if (chain([], i).breakaway) plain++;
      const r = chain(event, i);
      if (r.breakaway) {
        fast++;
        assert.equal(r.missed, 1);
      }
    }
    assert.ok(fast > plain * 2, `${fast} vs ${plain}`);
  });
});

describe('ADD_YARDS YAC_BASE (docs/03 §5.4, T2-10d)', () => {
  it("raises the carrier's run after the catch by baseScale × yards; a tackler's does not count", () => {
    const route = pack.routes.find((r) => r.id === 'SLANT')!;
    const chain = (mods: ActiveModifier[], seed: bigint) =>
      yacChain({
        carrier: wr,
        carrierSlot: 'X',
        sepCatch: 1,
        q: 0.35,
        route,
        tacklers: [{ player: cb, slot: 'CB1' }],
        balance,
        rng: createRng(seed, 'y'),
        situation,
        mods,
      });
    const own = [mod(wr.id, { op: 'ADD_YARDS', target: 'YAC_BASE', yards: 1 }, 'YAC')];
    const theirs = [mod(cb.id, { op: 'ADD_YARDS', target: 'YAC_BASE', yards: 1 }, 'YAC')];
    let shifted = 0;
    for (let i = 0n; i < 200n; i++) {
      const a = chain([], i);
      assert.deepEqual(chain(theirs, i), a);
      const d = chain(own, i).yards - a.yards;
      assert.ok(d >= -1e-9 && d <= balance.yac.baseScale + 1e-9, `${d}`);
      if (Math.abs(d - balance.yac.baseScale) < 1e-9) shifted++;
    }
    assert.ok(shifted > 150, `${shifted}`);
  });
});

describe('ADD_YARDS BREAKAWAY (docs/03 §5.4, T2-22)', () => {
  it("raises the carrier's breakaway mean; a tackler's does not count", () => {
    const route = pack.routes.find((r) => r.id === 'SLANT')!;
    const chain = (mods: ActiveModifier[], seed: bigint) =>
      yacChain({
        carrier: wr,
        carrierSlot: 'X',
        sepCatch: 1,
        q: 0.35,
        route,
        tacklers: [{ player: cb, slot: 'CB1' }],
        balance,
        rng: createRng(seed, 'b'),
        situation,
        mods,
      });
    const own = [mod(wr.id, { op: 'ADD_YARDS', target: 'BREAKAWAY', yards: 8 }, 'CONTACT')];
    const theirs = [mod(cb.id, { op: 'ADD_YARDS', target: 'BREAKAWAY', yards: 8 }, 'CONTACT')];
    let longer = 0;
    let broke = 0;
    for (let i = 0n; i < 400n; i++) {
      const a = chain([], i);
      assert.deepEqual(chain(theirs, i), a);
      const b = chain(own, i);
      if (!a.breakaway) assert.equal(b.yards, a.yards);
      else {
        broke++;
        if (b.yards > a.yards) longer++;
      }
    }
    assert.ok(broke > 0 && longer === broke, `${longer} / ${broke}`);
  });
});
