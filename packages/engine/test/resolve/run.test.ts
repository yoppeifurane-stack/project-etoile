/**
 * Run resolution: lanes, the runner's choice, yards to first contact, the contact chain,
 * fumbles and the QB sneak (docs/03 §7.4–7.8, T1-13).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FactorLog,
  createRng,
  dmath,
  initialState,
  resolveRun,
  standardTeam,
  type GameState,
  type RunInput,
  type TeamSnapshot,
} from '../../src/index.ts';
import { formulaContent } from '../support/content.ts';

const { pack, balance, rules } = formulaContent();
const play = (id: string) => pack.offPlays.find((p) => p.id === id)!;
const call = (id: string) => pack.defCalls.find((c) => c.id === id)!;
const home = standardTeam('HOME');
const away = standardTeam('AWAY');
const R = balance.run;

const state: GameState = {
  ...initialState(rules, 'AWAY'),
  phase: 'SCRIMMAGE',
  possession: 'HOME',
  ballOn10: 250,
  down: 1,
  distance10: 100,
};

function input(
  playId: string,
  callId: string,
  seed: bigint,
  over: Partial<RunInput> = {},
): RunInput {
  return {
    offenseTeam: home,
    defenseTeam: away,
    play: play(playId),
    call: call(callId),
    content: pack,
    state,
    balance,
    rng: createRng(seed, 'run-test'),
    situation: { offenseHome: false, clutch: false, neutral: true },
    ...over,
  };
}
const many = (playId: string, callId: string, n = 1500, over: Partial<RunInput> = {}) =>
  Array.from({ length: n }, (_, i) => resolveRun(input(playId, callId, BigInt(i), over)));
const avg = (xs: readonly { yards: number }[]) => xs.reduce((s, r) => s + r.yards, 0) / xs.length;
const rated = (team: TeamSnapshot, pos: string, attrs: Record<string, number>): TeamSnapshot => ({
  ...team,
  players: team.players.map((p) =>
    p.position === pos ? { ...p, attrs: { ...p.attrs, ...attrs } } : p,
  ),
});

describe('lanes (docs/03 §7.4)', () => {
  it('main at the point of attack, bounce one gap outside, cutback two gaps back', () => {
    const r = resolveRun(input('I_FORM_IZ', 'NICKEL_C3', 1n));
    const poa = r.detail.blocking!.poa;
    const [main, bounce, cutback] = r.detail.lanes!;
    assert.deepEqual([main!.lane, bounce!.lane, cutback!.lane], ['MAIN', 'BOUNCE', 'CUTBACK']);
    assert.equal(main!.pos, poa);
    assert.equal(bounce!.pos, poa + Math.sign(poa));
    assert.equal(cutback!.pos, poa - 2 * Math.sign(poa));
  });

  it('quality = laneBase + nearby blocks (won +, lost −, by closeness) − fitting unblocked defenders', () => {
    for (let i = 0; i < 50; i++) {
      const r = resolveRun(input('SB12_IZ', 'BASE43_C3', BigInt(i)));
      const b = r.detail.blocking!;
      const concept = pack.runConcepts.find((c) => c.id === 'IZ')!;
      for (const l of r.detail.lanes!) {
        let want =
          concept.laneBase[l.lane === 'MAIN' ? 'main' : l.lane === 'BOUNCE' ? 'bounce' : 'cutback'];
        for (const blk of b.blocks) {
          const w = Math.max(0, 1 - Math.abs(blk.pos - l.pos) / R.laneRadius);
          want += (blk.won ? R.blockWin : -R.blockLoss) * w;
        }
        for (const u of b.unblocked)
          if (Math.abs(u.pos - l.pos) <= R.fitRadius)
            want -= R.unblockedPen * Math.min(1, Math.max(0, (70 - R.fitCenter) / R.fitScale));
        // Standard roster: PUR − PRC = 0, so no cutback over-pursuit bonus.
        assert.ok(Math.abs(l.quality - want) < 1e-9, `${l.lane}: ${l.quality} vs ${want}`);
      }
    }
  });

  it('a runner with better vision picks the best lane more often', () => {
    const best = (team: TeamSnapshot) => {
      let hits = 0;
      for (let i = 0; i < 800; i++) {
        const r = resolveRun(input('SB12_IZ', 'BASE43_C3', BigInt(i), { offenseTeam: team }));
        const top = [...r.detail.lanes!].sort((a, b) => b.quality - a.quality)[0]!;
        if (r.detail.chosen === top.lane) hits++;
      }
      return hits / 800;
    };
    assert.ok(best(rated(home, 'RB', { BCV: 95 })) > best(rated(home, 'RB', { BCV: 40 })) + 0.1);
  });
});

describe('yards to first contact and penetration (docs/03 §7.5)', () => {
  it('without penetration the runner is stopped no worse than run.minYbc; with it down to penMinYbc', () => {
    const rs = many('SB12_IZ', 'GL_C0', 1500);
    let pen = 0;
    for (const r of rs) {
      const d = r.detail;
      if (d.penetration) {
        pen++;
        assert.ok(d.ybc! >= R.penMinYbc && d.ybc! <= 0);
      } else assert.ok(d.ybc! >= R.minYbc);
    }
    assert.ok(pen > 0, 'a heavy goal-line box penetrates sometimes');
  });

  it('penetration is a recorded probability on the defender’s ACC', () => {
    const log = new FactorLog();
    for (let i = 0; i < 100; i++) resolveRun(input('SB12_IZ', 'GL_C0', BigInt(i), { flog: log }));
    const e = log.entries.find((x) => x.check === 'penetration')!;
    assert.ok(Math.abs(e.value - dmath.sigmoid(R.penBase)) < 1e-12);
    assert.deepEqual(
      e.factors.map((f) => f.key),
      ['penetration.quickness'],
    );
  });
});

describe('a run play (docs/03 §7)', () => {
  it('produces valid outcomes and takes 4–6 s + 0.1 × yards', () => {
    for (const r of many('I_FORM_POWER', 'BASE43_C3', 800)) {
      const o = r.outcome;
      if (o.type === 'TURNOVER') {
        assert.equal(r.type, 'FUMBLE');
        assert.equal(o.kind, 'FUMBLE');
        continue;
      }
      assert.equal(o.type, 'SCRIMMAGE');
      if (o.type !== 'SCRIMMAGE') continue;
      assert.equal(r.yards, Math.round(o.yards10 / 10));
      assert.equal(r.type, r.yards < 0 ? 'RUN_LOSS' : 'RUN');
      const s = o.seconds!;
      const t = balance.playTime;
      assert.ok(s >= t.run.min && s <= t.run.max + Math.round(t.runK * Math.max(0, r.yards)) + 1);
    }
  });

  it('runs into a light box (Nickel, two-high) gain more than into a heavy one (§6.11)', () => {
    for (const p of ['I_FORM_IZ', 'I_FORM_POWER']) {
      const light = avg(many(p, 'NICKEL_C2'));
      const heavy = avg(many(p, 'BASE43_C3'));
      assert.ok(
        light > heavy + 0.5,
        `${p}: nickel ${light.toFixed(2)} vs base ${heavy.toFixed(2)}`,
      );
    }
  });

  it('better blockers and a better back gain more', () => {
    const base = avg(many('SB12_IZ', 'BASE43_C3'));
    const line = ['OT', 'OG', 'C'].reduce((t, pos) => rated(t, pos, { RBF: 90, RBP: 90 }), home);
    assert.ok(avg(many('SB12_IZ', 'BASE43_C3', 1500, { offenseTeam: line })) > base + 0.5);
    const back = rated(home, 'RB', { ELU: 95, BTK: 95, ACC: 95, SPD: 95 });
    assert.ok(avg(many('SB12_IZ', 'BASE43_C3', 1500, { offenseTeam: back })) > base + 0.5);
  });

  it('open levels before the first contact add yards', () => {
    for (const r of many('I_FORM_IZ', 'NICKEL_C2', 300)) {
      const d = r.detail;
      if (d.penetration) continue;
      assert.ok(d.ybc! >= R.minYbc);
    }
  });

  it('a run past every level is a breakaway', () => {
    const rs = many('I_FORM_IZ', 'NICKEL_C2', 3000);
    const broke = rs.filter((r) => r.detail.breakaway);
    assert.ok(broke.length > 0);
    assert.ok(avg(broke) > 15);
  });

  it('the same seed gives the same run', () => {
    assert.deepEqual(
      resolveRun(input('SB12_COUNTER', 'BASE34_C3', 4n)),
      resolveRun(input('SB12_COUNTER', 'BASE34_C3', 4n)),
    );
  });
});

describe('contact and fumbles (docs/03 §7.6–7.7)', () => {
  it('a second defender close by may rally: a recorded check, and +tackle.rally on the tackle', () => {
    const log = new FactorLog();
    for (let i = 0; i < 300; i++) resolveRun(input('SB12_IZ', 'GL_C0', BigInt(i), { flog: log }));
    const rally = log.entries.filter((e) => e.check === 'rally');
    assert.ok(rally.length > 0);
    assert.deepEqual(
      rally[0]!.factors.map((f) => f.key),
      ['rally.pursuit'],
    );
    const tackles = log.entries.filter(
      (e) => e.check === 'tackle' && e.factors.some((f) => f.key === 'tackle.rally'),
    );
    assert.ok(tackles.length > 0);
    for (const t of tackles)
      assert.equal(t.factors.find((f) => f.key === 'tackle.rally')!.logit, balance.tackle.rally);
  });

  it('fumbles: a check per contact; the defense recovers about half; offense recoveries are runs', () => {
    const loud = { ...balance, fumble: { ...balance.fumble, base: -1.5 } };
    const rs = many('SB12_IZ', 'BASE43_C3', 3000, { balance: loud });
    const fumbled = rs.filter((r) => r.detail.fumble);
    assert.ok(fumbled.length > 100);
    const lost = fumbled.filter((r) => r.detail.fumble!.defenseRecovers);
    const share = lost.length / fumbled.length;
    assert.ok(Math.abs(share - balance.fumble.defenseRecovery) < 0.07, `lost ${share}`);
    for (const r of fumbled) {
      if (r.detail.fumble!.defenseRecovers) {
        assert.equal(r.type, 'FUMBLE');
        assert.equal(r.outcome.type, 'TURNOVER');
      } else assert.notEqual(r.type, 'FUMBLE');
    }
    // A fumble ends the run: no contacts after it.
    for (const r of fumbled) assert.equal(r.detail.contacts!.at(-1), r.detail.fumble!.tackler);
  });

  it('standard rosters fumble rarely (about sigmoid(fumble.base) per contact)', () => {
    const rs = many('SB12_IZ', 'BASE43_C3', 4000);
    const contacts = rs.reduce((s, r) => s + r.detail.contacts!.length, 0);
    const fumbles = rs.filter((r) => r.detail.fumble).length;
    const rate = fumbles / contacts;
    assert.ok(rate < 3 * dmath.sigmoid(balance.fumble.base) + 0.002, `rate ${rate}`);
  });
});

describe('QB sneak (docs/03 §7.8)', () => {
  const sneakState: GameState = { ...state, ballOn10: 990, distance10: 10, down: 3 };
  it('about 80% with equal players; success gains at least a yard, failure none', () => {
    const rs = many('GL_SNEAK', 'GL_C0', 2000, { state: sneakState });
    const made = rs.filter((r) => r.detail.sneak!.success);
    const rate = made.length / rs.length;
    assert.ok(Math.abs(rate - 0.8) < 0.04, `sneak ${rate}`);
    for (const r of made) assert.ok(r.yards >= 1);
    for (const r of rs.filter((x) => !x.detail.sneak!.success)) assert.equal(r.yards, 0);
  });

  it('a stronger line and quarterback push more', () => {
    const strong = ['OT', 'OG', 'C', 'QB'].reduce(
      (t, pos) => rated(t, pos, { RBP: 90, STR: 90 }),
      home,
    );
    const rate = (team: TeamSnapshot) =>
      many('GL_SNEAK', 'GL_C0', 1500, { state: sneakState, offenseTeam: team }).filter(
        (r) => r.detail.sneak!.success,
      ).length / 1500;
    assert.ok(rate(strong) > rate(home) + 0.05);
  });
});
