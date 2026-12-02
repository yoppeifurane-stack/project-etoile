/**
 * Protection, blitz pickup, rush win time, free rushers and pressure time (docs/03 §6.2).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BalanceSchema,
  DefCallSchema,
  FormationSchema,
  FrontsFileSchema,
  OffPlaySchema,
  type BalanceConfig,
  type DefCall,
  type Front,
  type OffPlay,
} from '@etoile/content';
import { noSpread } from '../support/content.ts';
import {
  FactorLog,
  assignProtection,
  createRng,
  defenseSlots,
  dropTime,
  lineup,
  offenseSlots,
  resolveRush,
  rushWinTime,
  standardTeam,
  type ActiveModifier,
  type PlayerSnapshot,
  type RushInput,
  type TeamSnapshot,
} from '../../src/index.ts';

const read = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/${file}`, import.meta.url), 'utf8'));
const balance: BalanceConfig = noSpread(BalanceSchema.parse(read('balance.json')));
const fronts = FrontsFileSchema.parse(read('fronts.json')).fronts;
const front = (id: string): Front => fronts.find((f) => f.id === id)!;
const play = (id: string): OffPlay => OffPlaySchema.parse(read(`plays/offense/${id}.json`));
const call = (id: string): DefCall => DefCallSchema.parse(read(`plays/defense/${id}.json`));
const formation = (id: string) => FormationSchema.parse(read(`formations/${id}.json`));

const home = standardTeam('HOME');
const away = standardTeam('AWAY');

function scene(playId: string, callId: string, off: TeamSnapshot = home, def: TeamSnapshot = away) {
  const p = play(playId);
  const c = call(callId);
  const f = front(c.front);
  return {
    play: p,
    call: c,
    front: f,
    offense: lineup(off, offenseSlots(formation(p.formation), p.personnel)),
    defense: lineup(def, defenseSlots(f)),
  };
}

function input(
  playId: string,
  callId: string,
  seed: bigint,
  over: Partial<RushInput> = {},
): RushInput {
  return {
    ...scene(playId, callId),
    balance,
    rng: createRng(seed, 'rush-test'),
    situation: { offenseHome: false, clutch: false },
    ...over,
  };
}

/** Replaces one player's attributes on a team. */
function tweak(
  team: TeamSnapshot,
  id: string,
  attrs: Partial<PlayerSnapshot['attrs']>,
): TeamSnapshot {
  return {
    ...team,
    players: team.players.map((p) => (p.id === id ? { ...p, attrs: { ...p.attrs, ...attrs } } : p)),
  };
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe('lineup', () => {
  it('puts the starters in the formation and front slots', () => {
    const { offense, defense } = scene('SG_DBL_SMASH', 'NICKEL_C3');
    assert.equal(offense.QB?.id, 'HOME-QB1');
    assert.equal(offense.SL?.id, 'HOME-WR3');
    assert.equal(offense.Y?.id, 'HOME-TE1');
    assert.equal(Object.keys(offense).length, 11);
    assert.equal(defense.CB3?.id, 'AWAY-CB3');
    assert.equal(Object.keys(defense).length, 11);
  });

  it('never uses a player twice: the next one on the depth chart steps in', () => {
    const defense = lineup(away, defenseSlots(front('GOAL_LINE_D')));
    const ids = Object.values(defense).map((p) => p.id);
    assert.equal(new Set(ids).size, 11);
    assert.equal(defense.DL_L?.id, 'AWAY-DT3');
    assert.equal(defense.DL_R?.id, 'AWAY-DE4'); // DT1 already plays DT_L
  });

  it('fails when a slot cannot be filled', () => {
    const thin: TeamSnapshot = { ...home, depth: { ...home.depth, QB: [] } };
    assert.throws(() => lineup(thin, ['QB']), /QB/);
  });
});

describe('protection assignment (§6.2.1)', () => {
  it('4-man rush vs SLIDE_6 without a blitz: one-on-ones, the center doubles, the RB releases', () => {
    const s = scene('SG_DBL_SMASH', 'NICKEL_C3');
    const pr = assignProtection(s);
    assert.deepEqual(pr.blocks, [
      { rusher: 'DE_L', blockers: ['LT'] },
      { rusher: 'DT_L', blockers: ['LG', 'C'] },
      { rusher: 'DT_R', blockers: ['RG'] },
      { rusher: 'DE_R', blockers: ['RT'] },
    ]);
    assert.deepEqual(pr.pickups, []);
    assert.deepEqual(pr.unblocked, []);
    assert.deepEqual(pr.releases, ['RB']);
    assert.deepEqual(pr.stayIn, []);
  });

  it('a 6-man blitz keeps the check-release RB in to pick up the last blitzer', () => {
    const pr = assignProtection(scene('SG_DBL_SMASH', 'NICKEL_C0_BLITZ'));
    assert.deepEqual(
      pr.blocks.map((b) => [b.rusher, b.blockers]),
      [
        ['DE_L', ['LT']],
        ['DT_L', ['LG']],
        ['DT_R', ['RG']],
        ['DE_R', ['RT']],
        ['ILB_L', ['C']],
      ],
    );
    assert.deepEqual(pr.pickups, [{ rusher: 'ILB_R', back: 'RB' }]);
    assert.deepEqual(pr.stayIn, ['RB']);
  });

  it('FIVE protection against six rushers leaves one free', () => {
    const pr = assignProtection(scene('SG_QUICK_SLANT', 'NICKEL_C0_BLITZ'));
    assert.deepEqual(pr.unblocked, ['ILB_R']);
    assert.deepEqual(pr.pickups, []);
  });

  it('MAX_7 against seven: five linemen on the first five DL, RB and FB pick up the rest', () => {
    const pr = assignProtection(scene('I_FORM_PA_POST', 'GL_C0_ALL_OUT'));
    assert.deepEqual(
      pr.blocks.map((b) => b.rusher),
      ['DE_L', 'DL_L', 'DT_L', 'DT_R', 'DL_R'],
    );
    assert.deepEqual(pr.pickups, [
      { rusher: 'DE_R', back: 'RB' },
      { rusher: 'ILB_R', back: 'FB' },
    ]);
    assert.deepEqual(pr.unblocked, []);
  });

  it('3-4: three DL on LT, C, RT; the OLB to the right guard; the spare guard doubles', () => {
    const pr = assignProtection(scene('SG_DBL_SMASH', 'BASE34_C3'));
    assert.deepEqual(
      pr.blocks.map((b) => [b.rusher, b.blockers]),
      [
        ['DE_L', ['LT', 'LG']],
        ['NT', ['C']],
        ['DE_R', ['RT']],
        ['OLB_R', ['RG']],
      ],
    );
  });

  it('the spare lineman doubles the tougher neighbour', () => {
    const def = tweak(away, 'AWAY-DT2', { PMV: 95, STR: 95 });
    const s = {
      ...scene('SG_DBL_SMASH', 'NICKEL_C3'),
      defense: lineup(def, defenseSlots(front('NICKEL'))),
    };
    const doubled = assignProtection(s).blocks.find((b) => b.blockers.length === 2);
    assert.equal(doubled?.rusher, 'DT_R');
  });
});

describe('rush win time (§6.2.2)', () => {
  const rusher = away.players.find((p) => p.id === 'AWAY-DE1')!;
  const blocker = home.players.find((p) => p.id === 'HOME-OT1')!;
  const draws = (r: PlayerSnapshot, b: PlayerSnapshot, doubled = false, n = 4000) => {
    const rng = createRng(77n, 'win');
    const ctx = { balance, rng, situation: { offenseHome: false, clutch: false }, mods: [] };
    return Array.from({ length: n }, () => rushWinTime(r, 'DE_L', b, 'LT', doubled, ctx));
  };

  it('averages the base time between equal players and stays within the limits', () => {
    const t = draws(rusher, blocker);
    assert.ok(Math.abs(mean(t) - balance.rush.base) < 0.05, `${mean(t)}`);
    assert.ok(Math.min(...t) >= balance.rush.minWin && Math.max(...t) <= balance.rush.maxWin);
  });

  it('a better power or finesse rusher wins sooner (the better of the two is used)', () => {
    const power = { ...rusher, attrs: { ...rusher.attrs, PMV: 90 } };
    const finesse = { ...rusher, attrs: { ...rusher.attrs, FMV: 90 } };
    const expectedPower = balance.rush.base - balance.rush.k * 0.7 * 20;
    assert.ok(Math.abs(mean(draws(power, blocker)) - expectedPower) < 0.06);
    assert.ok(mean(draws(finesse, blocker)) < balance.rush.base - 0.4);
    const both = { ...rusher, attrs: { ...rusher.attrs, PMV: 90, FMV: 60 } };
    assert.ok(Math.abs(mean(draws(both, blocker)) - expectedPower) < 0.06, 'power is chosen');
  });

  it('a double team adds the bonus', () => {
    const single = draws(rusher, blocker, false, 500);
    const double = draws(rusher, blocker, true, 500);
    single.forEach((t, i) =>
      assert.ok(Math.abs(double[i]! - t - balance.rush.doubleTeamBonus) < 1e-9),
    );
  });
});

describe('pressure (§6.2.2)', () => {
  it('is the earliest arrival; free rushers arrive in about 1.6–2.0 s', () => {
    const times: number[] = [];
    for (let i = 0; i < 300; i++) {
      const r = resolveRush(input('SG_QUICK_SLANT', 'NICKEL_C0_BLITZ', BigInt(i)));
      const free = r.rushers.find((x) => x.free)!;
      assert.ok(free.arrival >= 1.6 && free.arrival <= 2.0, `${free.arrival}`);
      assert.equal(r.tPressure, Math.min(...r.rushers.map((x) => x.arrival)));
      assert.equal(r.pressurer, r.rushers.find((x) => x.arrival === r.tPressure)!.playerId);
      times.push(r.tPressure);
    }
    assert.ok(Math.max(...times) <= 2.0);
  });

  it('a faster free rusher arrives sooner', () => {
    const fast = tweak(away, 'AWAY-ILB2', { SPD: 90 });
    const a = resolveRush(input('SG_QUICK_SLANT', 'NICKEL_C0_BLITZ', 5n));
    const b = resolveRush({
      ...input('SG_QUICK_SLANT', 'NICKEL_C0_BLITZ', 5n),
      defense: lineup(fast, defenseSlots(front('NICKEL'))),
    });
    const free = (r: typeof a) => r.rushers.find((x) => x.free)!.arrival;
    assert.ok(Math.abs(free(a) - free(b) - balance.rush.freeRusherSpdK * 20) < 1e-9);
  });

  it('pocket presence delays the pressure', () => {
    const cool = tweak(home, 'HOME-QB1', { PKT: 90 });
    const s = scene('SG_DBL_SMASH', 'NICKEL_C3', cool);
    const a = resolveRush(input('SG_DBL_SMASH', 'NICKEL_C3', 9n));
    const b = resolveRush({ ...input('SG_DBL_SMASH', 'NICKEL_C3', 9n), offense: s.offense });
    assert.ok(Math.abs(b.tPressure - a.tPressure - balance.rush.pocketK * 20) < 1e-9);
  });

  it('a bootleg delays the backside rushers', () => {
    const boot = resolveRush(input('I_FORM_BOOT_FLOOD', 'BASE43_C3', 3n));
    const flat = resolveRush({
      ...input('I_FORM_BOOT_FLOOD', 'BASE43_C3', 3n),
      play: { ...play('I_FORM_BOOT_FLOOD'), family: 'PLAY_ACTION', drop: 'PA_UC' },
    });
    const at = (r: typeof boot, slot: string) => r.rushers.find((x) => x.slot === slot)!.arrival;
    assert.ok(
      Math.abs(at(boot, 'DE_L') - at(flat, 'DE_L') - balance.rush.bootBacksideDelay) < 1e-9,
    );
    assert.equal(at(boot, 'DE_R'), at(flat, 'DE_R'));
  });

  it('more rushers mean earlier pressure; MAX_7 leaves fewer free rushers than FIVE', () => {
    const avg = (playId: string, callId: string, key: 'tPressure' | 'free') =>
      mean(
        Array.from({ length: 400 }, (_, i) => {
          const r = resolveRush(input(playId, callId, BigInt(1000 + i)));
          return key === 'free' ? r.rushers.filter((x) => x.free).length : r.tPressure;
        }),
      );
    assert.ok(
      avg('SG_DBL_SMASH', 'NICKEL_C0_BLITZ', 'tPressure') <
        avg('SG_DBL_SMASH', 'NICKEL_C3', 'tPressure'),
    );
    assert.ok(
      avg('I_FORM_PA_POST', 'GL_C0_ALL_OUT', 'free') <
        avg('SG_QUICK_SLANT', 'GL_C0_ALL_OUT', 'free'),
    );
    const fourMan = avg('SG_DBL_SMASH', 'NICKEL_C3', 'tPressure');
    assert.ok(fourMan > 2.3 && fourMan < 3.8, `4-man pressure ${fourMan}`);
  });

  it('a pickup is a recorded probability; failing it frees the blitzer', () => {
    let freed = 0;
    for (let i = 0; i < 400; i++) {
      const log = new FactorLog();
      const r = resolveRush(input('SG_DBL_SMASH', 'NICKEL_C0_BLITZ', BigInt(i), { flog: log }));
      const p = log.entries.find((e) => e.check === 'pickup')!;
      assert.ok(Math.abs(p.value - 1 / (1 + Math.exp(-balance.pickup.base))) < 1e-9);
      assert.deepEqual(
        p.factors.map((f) => f.key),
        ['pickup.awareness', 'pickup.blocking'],
      );
      const ilb = r.rushers.find((x) => x.slot === 'ILB_R')!;
      if (ilb.free) freed++;
      else assert.deepEqual(ilb.blockers, ['HOME-RB1']);
    }
    const rate = freed / 400;
    assert.ok(rate > 0.25 && rate < 0.38, `pickup failure ${rate}`);
  });

  it('abilities: ADD_TIME on RUSH_WIN for the rusher, on POCKET for the QB', () => {
    const mods: ActiveModifier[] = [
      {
        playerId: 'AWAY-DE1',
        abilityId: 'DL_SPEED',
        hook: 'PASS_RUSH',
        modifier: { op: 'ADD_TIME', target: 'RUSH_WIN', seconds: -0.3 },
      },
      {
        playerId: 'HOME-QB1',
        abilityId: 'QB_POCKET',
        hook: 'PASS_RUSH',
        modifier: { op: 'ADD_TIME', target: 'POCKET', seconds: 0.5 },
      },
    ];
    const a = resolveRush(input('SG_DBL_SMASH', 'NICKEL_C3', 21n));
    const b = resolveRush(input('SG_DBL_SMASH', 'NICKEL_C3', 21n, { mods }));
    const de = (r: typeof a) => r.rushers.find((x) => x.slot === 'DE_L')!;
    assert.ok(Math.abs(de(a).arrival - de(b).arrival - 0.3) < 1e-9);
    const earliest = Math.min(...b.rushers.map((x) => x.arrival));
    assert.ok(Math.abs(b.tPressure - earliest - 0.5) < 1e-9);
  });

  it('records each pickup: the back, and whether she held (T2-10d)', () => {
    for (let i = 0; i < 50; i++) {
      const r = resolveRush(input('SG_DBL_SMASH', 'NICKEL_C0_BLITZ', BigInt(i)));
      const ilb = r.rushers.find((x) => x.slot === 'ILB_R')!;
      assert.deepEqual(ilb.pickup, { back: 'HOME-RB1', held: !ilb.free });
      for (const x of r.rushers) if (x.slot !== 'ILB_R') assert.equal(x.pickup, undefined);
    }
  });

  it('a pickup logit counts only for the back and the rusher of that pickup (T2-10d)', () => {
    const r0 = resolveRush(input('SG_DBL_SMASH', 'NICKEL_C0_BLITZ', 3n));
    const blitzer = r0.rushers.find((x) => x.slot === 'ILB_R')!.playerId;
    const logit = (playerId: string, value: number): ActiveModifier => ({
      playerId,
      abilityId: `T_${playerId}`,
      hook: 'PASS_RUSH',
      modifier: { op: 'ADD_LOGIT', check: 'pickup', value },
    });
    const keys = (mods: ActiveModifier[]) => {
      const log = new FactorLog();
      resolveRush(input('SG_DBL_SMASH', 'NICKEL_C0_BLITZ', 3n, { mods, flog: log }));
      const p = log.entries.find((e) => e.check === 'pickup')!;
      return p.factors.map((f) => f.key).filter((k) => k.startsWith('ability:'));
    };
    assert.deepEqual(keys([logit('HOME-WR1', 1), logit('AWAY-DE1', -0.8)]), []);
    assert.deepEqual(keys([logit('HOME-RB1', 1)]), ['ability:T_HOME-RB1']);
    assert.deepEqual(keys([logit(blitzer, -0.8)]), [`ability:T_${blitzer}`]);
  });

  it("ADD_TIME FREE_ARRIVAL shortens a free rusher's arrival, not a blocked one's (T2-10d)", () => {
    let free = 0;
    for (let i = 0; i < 60; i++) {
      const a = resolveRush(input('SG_DBL_SMASH', 'NICKEL_C0_BLITZ', BigInt(i)));
      const ilb = a.rushers.find((x) => x.slot === 'ILB_R')!;
      const mods: ActiveModifier[] = [
        {
          playerId: ilb.playerId,
          abilityId: 'T_BLITZ',
          hook: 'PASS_RUSH',
          modifier: { op: 'ADD_TIME', target: 'FREE_ARRIVAL', seconds: -0.15 },
        },
      ];
      const b = resolveRush(input('SG_DBL_SMASH', 'NICKEL_C0_BLITZ', BigInt(i), { mods }));
      const ilb2 = b.rushers.find((x) => x.slot === 'ILB_R')!;
      assert.equal(ilb2.free, ilb.free);
      const d = ilb.arrival - ilb2.arrival;
      if (ilb.free) {
        free++;
        assert.ok(Math.abs(d - 0.15) < 1e-9);
      } else assert.equal(d, 0);
    }
    assert.ok(free > 5);
  });

  it('is reproducible, and recording does not change the random draws', () => {
    assert.deepEqual(
      resolveRush(input('SG_DBL_SMASH', 'NICKEL_C0_BLITZ', 8n)),
      resolveRush(input('SG_DBL_SMASH', 'NICKEL_C0_BLITZ', 8n)),
    );
    const withLog = resolveRush(
      input('SG_DBL_SMASH', 'NICKEL_C0_BLITZ', 8n, { flog: new FactorLog() }),
    );
    assert.deepEqual(withLog, resolveRush(input('SG_DBL_SMASH', 'NICKEL_C0_BLITZ', 8n)));
  });
});

describe('drop time (§6.2.3)', () => {
  it('comes from balance.json', () => {
    assert.equal(dropTime('SG_QUICK', balance), 0.9);
    assert.equal(dropTime('UC_7', balance), 2.5);
    assert.equal(dropTime('BOOT', balance), 2.2);
  });
});
