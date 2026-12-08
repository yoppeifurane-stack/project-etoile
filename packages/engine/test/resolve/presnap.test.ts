/**
 * Pre-snap reads: disguise, coverage and blitz reads, hot routes, audibles (docs/03 §5.5, T1-16).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FactorLog,
  createRng,
  dmath,
  hotRouteFor,
  hotRouteOf,
  initialState,
  readDefense,
  resolvePass,
  sightAdjusted,
  standardTeam,
  type ActiveModifier,
  type GameState,
  type PreSnapReadInput,
  type TeamSnapshot,
} from '../../src/index.ts';
import { formulaContent } from '../support/content.ts';

const { pack, balance, rules } = formulaContent();
const S = balance.presnap;
const play = (id: string) => pack.offPlays.find((p) => p.id === id)!;
const call = (id: string) => pack.defCalls.find((c) => c.id === id)!;
const home = standardTeam('HOME');
const away = standardTeam('AWAY');
const state: GameState = {
  ...initialState(rules, 'AWAY'),
  phase: 'SCRIMMAGE',
  possession: 'HOME',
  ballOn10: 250,
  down: 1,
  distance10: 100,
};
const neutral = { offenseHome: false, clutch: false, neutral: true };

function read(playId: string, callId: string, seed: bigint, over: Partial<PreSnapReadInput> = {}) {
  return readDefense({
    offenseTeam: home,
    play: play(playId),
    call: call(callId),
    content: pack,
    state,
    balance,
    rng: createRng(seed, 'presnap-test'),
    situation: neutral,
    disguised: false,
    ...over,
  });
}
const withQb = (attrs: Record<string, number>): TeamSnapshot => ({
  ...home,
  players: home.players.map((p) =>
    p.position === 'QB' ? { ...p, attrs: { ...p.attrs, ...attrs } } : p,
  ),
});
const rate = (xs: readonly boolean[]) => xs.filter(Boolean).length / xs.length;

describe('coverage read and disguise (docs/03 §5.5)', () => {
  it('idBase + idAwrK (AWR − 70) + idRdpK (RDP − 70), minus the disguise', () => {
    const log = new FactorLog();
    read('SG_DIG', 'NICKEL_C3', 1n, { flog: log });
    const e = log.entries.find((x) => x.check === 'coverageRead')!;
    assert.ok(Math.abs(e.value - dmath.sigmoid(S.idBase)) < 1e-12);
    const d = new FactorLog();
    read('SG_DIG', 'NICKEL_C3', 1n, { flog: d, disguised: true });
    const f = d.entries.find((x) => x.check === 'coverageRead')!;
    assert.ok(Math.abs(f.value - dmath.sigmoid(S.idBase - S.disguisePen)) < 1e-12);
  });

  it('a misread sees the shown coverage: the actual one, or its disguise', () => {
    for (let i = 0; i < 300; i++) {
      const plain = read('SG_DIG', 'NICKEL_C3', BigInt(i));
      assert.equal(plain.shown, 'C3');
      assert.equal(plain.perceived, 'C3', 'undisguised: a misread still sees what is there');
      const r = read('SG_DIG', 'NICKEL_C3', BigInt(i), { disguised: true });
      assert.equal(r.shown, 'C4');
      assert.equal(r.perceived, r.readCorrect ? 'C3' : 'C4');
    }
  });

  it('a smarter quarterback reads more coverages right', () => {
    const p = (team: TeamSnapshot) =>
      rate(
        Array.from(
          { length: 2000 },
          (_, i) =>
            read('SG_DIG', 'NICKEL_C3', BigInt(i), { offenseTeam: team, disguised: true })
              .readCorrect,
        ),
      );
    assert.ok(p(withQb({ AWR: 95, RDP: 95 })) > p(home) + 0.25);
  });
});

describe('blitz read and hot routes (docs/03 §5.5)', () => {
  it('only against a blitz; about sigmoid(blitzIdBase) at AWR 70', () => {
    assert.equal(read('SG_DIG', 'NICKEL_C3', 1n).blitzRead, null);
    const r = rate(
      Array.from(
        { length: 3000 },
        (_, i) => read('SG_DIG', 'NICKEL_C0_BLITZ', BigInt(i)).blitzRead === true,
      ),
    );
    assert.ok(Math.abs(r - dmath.sigmoid(S.blitzIdBase)) < 0.03, `blitz read ${r}`);
  });

  it('the hot route is the quickest route that is not a screen or a stay-in check', () => {
    const p = play('SG_DBL_SMASH');
    const slot = hotRouteFor(p, call('NICKEL_C0_BLITZ'), pack.routes)!;
    // Ranked after the sight adjust (T20-05).
    const ready = (s: string) =>
      hotRouteOf(pack.routes.find((r) => r.id === p.routes![s as 'X']!.route)!, pack.routes)
        .readyTime;
    for (const s of Object.keys(p.routes!)) {
      const a = p.routes![s as 'X']!;
      const route = pack.routes.find((r) => r.id === a.route)!;
      if (route.class === 'SCREEN' || a.blitzCheck) continue;
      assert.ok(ready(slot) <= ready(s), `${slot} vs ${s}`);
    }
    const r = Array.from({ length: 200 }, (_, i) =>
      read('SG_DBL_SMASH', 'NICKEL_C0_BLITZ', BigInt(i)),
    );
    for (const x of r) assert.equal(x.hotRoute, x.blitzRead ? slot : null);
  });

  it('the hot receiver sight-adjusts to a quicker route; the rest of the play stays (T20-05)', () => {
    const p = play('EMPTY_FOUR_VERTS');
    const slot = hotRouteFor(p, call('NICKEL_C0_BLITZ'), pack.routes)!;
    const before = pack.routes.find((r) => r.id === p.routes![slot]!.route)!;
    assert.ok(before.sightAdjust, `${before.id} has a sight adjust`);
    const adjusted = sightAdjusted(p, slot, pack.routes);
    assert.equal(adjusted.routes![slot]!.route, before.sightAdjust);
    const after = pack.routes.find((r) => r.id === before.sightAdjust)!;
    assert.ok(after.readyTime < before.readyTime);
    for (const s of Object.keys(p.routes!) as 'X'[])
      if (s !== slot) assert.deepEqual(adjusted.routes![s], p.routes![s]);
    // A route without one stays as it is.
    const quick = play('SG_QUICK_SLANT');
    const q = hotRouteFor(quick, call('NICKEL_C0_BLITZ'), pack.routes)!;
    assert.equal(sightAdjusted(quick, q, pack.routes), quick);
  });

  it('a read blitz slides the protection: +hotPickupBonus on the pickup', () => {
    const log = new FactorLog();
    resolvePass({
      offenseTeam: home,
      defenseTeam: away,
      play: play('SG_DBL_SMASH'),
      call: call('NICKEL_C0_BLITZ'),
      content: pack,
      state,
      balance,
      rng: createRng(1n, 'hot'),
      situation: neutral,
      hotRoute: 'SL',
      flog: log,
    });
    const pick = log.entries.filter((e) => e.check === 'pickup');
    assert.ok(pick.length > 0);
    for (const e of pick)
      assert.ok(e.factors.some((f) => f.key === 'pickup.hotRead' && f.logit === S.hotPickupBonus));
  });
});

describe('audibles (docs/03 §5.5)', () => {
  it('a play bad against the perceived coverage checks to a play for it in the same formation', () => {
    // Toss is tagged badVsCover2; the I-formation has a quick pass to check to.
    const r = read('I_FORM_TOSS', 'BASE43_C2', 1n, { offenseTeam: withQb({ AWR: 99, RDP: 99 }) });
    if (r.perceived === 'C2') {
      assert.ok(r.audible);
      const to = play(r.audible!);
      assert.equal(to.formation, 'I_FORM');
      assert.equal(to.personnel, '21');
      assert.equal(r.play.id, r.audible);
    }
  });

  it('a run into a box audibleBoxMargin bigger than its blockers checks to a pass for it', () => {
    // 11 personnel shotgun: 6 blockers; 4-3 with a single-high safety: 8 in the box.
    const rs = Array.from({ length: 50 }, (_, i) => read('SG_IZ', 'BASE43_C3', BigInt(i)));
    for (const r of rs) {
      assert.ok(r.audible, 'checked out');
      assert.equal(play(r.audible!).kind, 'PASS');
      assert.equal(play(r.audible!).formation, 'SHOTGUN');
    }
    // 12 personnel: 7 blockers against 8 — one short is not enough.
    assert.ok(
      Array.from({ length: 50 }, (_, i) => read('SB12_IZ', 'BASE43_C3', BigInt(i))).every(
        (r) => !r.audible,
      ),
    );
  });

  it('no audible below audibleMinAwr unless an ability grants it', () => {
    const low = withQb({ AWR: 50 });
    assert.ok(
      Array.from({ length: 50 }, (_, i) =>
        read('SG_IZ', 'BASE43_C3', BigInt(i), { offenseTeam: low }),
      ).every((r) => !r.audible),
    );
    const grant: ActiveModifier = {
      playerId: low.depth.QB![0]!,
      abilityId: 'FIELD_GENERAL',
      hook: 'PRE_SNAP_READ',
      modifier: { op: 'GRANT_OPTION', option: 'AUDIBLE' },
    };
    const granted = Array.from({ length: 50 }, (_, i) =>
      read('SG_IZ', 'BASE43_C3', BigInt(i), { offenseTeam: low, mods: [grant] }),
    );
    assert.ok(granted.some((r) => r.audible));
  });

  it('a good play stays', () => {
    for (let i = 0; i < 50; i++) assert.equal(read('SG_DIG', 'NICKEL_C4', BigInt(i)).audible, null);
  });
});
