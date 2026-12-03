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
import {
  holdersFor,
  offenseSucceeded,
  ownPlay,
  pairedDiff,
  prepared,
  roleOf,
  shadowOf,
} from '../lib/ability-ab.ts';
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

describe('the holder’s own plays (T2-10b)', () => {
  it('roles: receivers, coverage, rushers; the rest by team', () => {
    assert.equal(roleOf(def('WR_BURNER')), 'receiver');
    assert.equal(roleOf(def('WR_SURE_HANDS')), 'receiver');
    assert.equal(roleOf(def('CB_SHUTDOWN')), 'coverage');
    assert.equal(roleOf(def('CB_BALL_HAWK')), 'coverage');
    assert.equal(roleOf(def('DL_SPEED_RUSH')), 'rusher');
    assert.equal(roleOf(def('LB_BLITZER')), 'rusher');
    assert.equal(roleOf(def('RB_PICKUP')), 'pickup');
    assert.equal(roleOf(def('OL_WALL')), 'blocker');
    assert.equal(roleOf(def('OL_ANCHOR')), 'blocker');
    assert.equal(roleOf(def('WR_DEEP_THREAT')), 'team');
    // T2-22: Elite again, with her own tackles (reroll): measured as a tackler.
    assert.equal(roleOf(def('LB_GREEN_DOT')), 'tackler');
    // T2-22: a rusher whose ability also reaches the run.
    assert.equal(roleOf(def('DL_INTERIOR')), 'rusher');
    assert.equal(roleOf(def('QB_PA_ARTIST')), 'playAction');
    assert.equal(roleOf(def('RED_BUTTERFINGERS')), 'team');
    assert.equal(roleOf(def('GEN_IRON')), 'injury');
    assert.equal(roleOf(def('RED_GLASS')), 'injury');
    assert.equal(roleOf(def('RB_SECURITY')), 'fumble');
    assert.equal(roleOf(def('RED_FUMBLER')), 'fumble');
  });

  const pass = (players: Record<string, unknown>, result: Record<string, unknown>) =>
    ({
      kind: 'PASS',
      offense: 'HOME',
      down: 1,
      distance: 10,
      players: { tacklers: [], ...players },
      result: { type: 'COMPLETE', yards: 12, ...result },
    }) as unknown as Parameters<typeof ownPlay>[0];

  it('receiver and coverage: only plays at the holder, from her side', () => {
    const p = pass({ target: 'HOME-WR1', defender: 'AWAY-CB1' }, {});
    assert.equal(ownPlay(p, 'receiver', ['HOME-WR1'], 'HOME'), true);
    assert.equal(ownPlay(p, 'receiver', ['HOME-WR2'], 'HOME'), null);
    assert.equal(ownPlay(p, 'coverage', ['AWAY-CB1'], 'AWAY'), false);
  });

  it('injury: her snaps; fumble: her touches', () => {
    const run = (result: Record<string, unknown>) =>
      ({
        kind: 'RUN',
        offense: 'HOME',
        down: 1,
        distance: 10,
        participants: ['HOME-RB1', 'AWAY-DE1'],
        players: { carrier: 'HOME-RB1', tacklers: [] },
        result: { type: 'RUN', yards: 3, ...result },
      }) as unknown as Parameters<typeof ownPlay>[0];
    assert.equal(ownPlay(run({}), 'injury', ['HOME-RB1'], 'HOME'), false);
    assert.equal(
      ownPlay(
        run({ injuries: [{ playerId: 'HOME-RB1', weeks: 1 }] }),
        'injury',
        ['HOME-RB1'],
        'HOME',
      ),
      true,
    );
    assert.equal(ownPlay(run({}), 'injury', ['HOME-QB1'], 'HOME'), null);
    assert.equal(ownPlay(run({ run: { fumble: 'KEPT' } }), 'fumble', ['HOME-RB1'], 'HOME'), true);
    assert.equal(ownPlay(run({}), 'fumble', ['HOME-RB1'], 'HOME'), false);
    assert.equal(ownPlay(run({}), 'fumble', ['HOME-WR1'], 'HOME'), null);
  });

  it('blocker: every pass, success = no pressure through her', () => {
    const p = pass({ pressurer: 'AWAY-DE1', beaten: ['HOME-OT1'] }, {});
    assert.equal(ownPlay(p, 'blocker', ['HOME-OT1'], 'HOME'), false);
    assert.equal(ownPlay(p, 'blocker', ['HOME-OG1'], 'HOME'), true);
  });

  it('pickup: passes with a pickup that names her; success = pressure for the defense (T2-10d)', () => {
    const pk = [{ back: 'HOME-RB1', rusher: 'AWAY-ILB1', held: false }];
    const p = pass({ pressurer: 'AWAY-ILB1', pickups: pk }, {});
    assert.equal(ownPlay(p, 'pickup', ['AWAY-ILB1'], 'AWAY'), true);
    assert.equal(ownPlay(p, 'pickup', ['HOME-RB1'], 'HOME'), false);
    assert.equal(ownPlay(p, 'pickup', ['AWAY-OLB1'], 'AWAY'), null);
    assert.equal(ownPlay(pass({ pickups: pk }, {}), 'pickup', ['HOME-RB1'], 'HOME'), true);
    assert.equal(
      ownPlay(pass({ pressurer: 'AWAY-DE2' }, {}), 'pickup', ['HOME-RB1'], 'HOME'),
      null,
    );
  });

  it('roles from the run blocks, tackles, reads, the fake, the pocket and deep passes (T2-14)', () => {
    assert.equal(roleOf(def('OL_ROAD_GRADER')), 'runBlocker');
    assert.equal(roleOf(def('TE_INLINE')), 'runBlocker');
    assert.equal(roleOf(def('DL_RUN_STUFFER')), 'runBlocker');
    assert.equal(roleOf(def('LB_THUMPER')), 'tackler');
    assert.equal(roleOf(def('S_ENFORCER')), 'tackler');
    assert.equal(roleOf(def('S_LAST_LINE')), 'tackler');
    assert.equal(roleOf(def('QB_FIELD_GENERAL')), 'reader');
    assert.equal(roleOf(def('QB_QUICK_RELEASE')), 'pocket');
    assert.equal(roleOf(def('S_CENTER_FIELDER')), 'deep');
    assert.equal(roleOf(def('TE_SEAM_BUSTER')), 'receiver');
    assert.equal(roleOf(def('GEN_LEADER')), 'team');
    assert.equal(roleOf(def('QB_GUNSLINGER')), 'team');
  });

  const run = (players: Record<string, unknown>, result: Record<string, unknown> = {}) =>
    ({
      kind: 'RUN',
      offense: 'HOME',
      down: 1,
      distance: 10,
      players: { tacklers: [], ...players },
      result: { type: 'RUN', yards: 2, ...result },
    }) as unknown as Parameters<typeof ownPlay>[0];
  const lookup = { pack: c.pack, balance: c.balance };

  it('runBlocker: runs with her block; success = her blocks went her way (T2-14)', () => {
    const p = run({
      runBlocks: [
        { blocker: 'HOME-OT1', defender: 'AWAY-DE1', won: true },
        { blocker: 'HOME-OG1', defender: 'AWAY-DT1', won: false },
      ],
    });
    assert.equal(ownPlay(p, 'runBlocker', ['HOME-OT1'], 'HOME'), true);
    assert.equal(ownPlay(p, 'runBlocker', ['HOME-OG1'], 'HOME'), false);
    assert.equal(ownPlay(p, 'runBlocker', ['AWAY-DT1'], 'AWAY'), true);
    assert.equal(ownPlay(p, 'runBlocker', ['HOME-C1'], 'HOME'), null);
    assert.equal(ownPlay(pass({}, {}), 'runBlocker', ['HOME-OT1'], 'HOME'), null);
  });

  it('tackler: plays with her tackle attempt (and her coverage with a CATCH hook); success = the offense failed (T2-14)', () => {
    const stop = run({ contacts: ['AWAY-S1', 'AWAY-ILB1'] }, { yards: 1 });
    assert.equal(ownPlay(stop, 'tackler', ['AWAY-S1'], 'AWAY'), true);
    assert.equal(ownPlay(stop, 'tackler', ['AWAY-CB1'], 'AWAY'), null);
    const gain = pass({ contacts: ['AWAY-S1'], defender: 'AWAY-CB1' }, {});
    assert.equal(ownPlay(gain, 'tackler', ['AWAY-S1'], 'AWAY'), false);
    assert.equal(ownPlay(gain, 'tackler', ['AWAY-CB1'], 'AWAY'), null);
    assert.equal(ownPlay(gain, 'tackler', ['AWAY-CB1'], 'AWAY', lookup, true), false);
  });

  it('pocket: her dropbacks; success = no pressure and no sack (T2-14)', () => {
    const clean = pass({ passer: 'HOME-QB1' }, { pass: { pressured: false } });
    const hurried = pass({ passer: 'HOME-QB1' }, { pass: { pressured: true } });
    const sack = pass({ passer: 'HOME-QB1' }, { type: 'SACK', yards: -6 });
    assert.equal(ownPlay(clean, 'pocket', ['HOME-QB1'], 'HOME'), true);
    assert.equal(ownPlay(hurried, 'pocket', ['HOME-QB1'], 'HOME'), false);
    assert.equal(ownPlay(sack, 'pocket', ['HOME-QB1'], 'HOME'), false);
    assert.equal(ownPlay(clean, 'pocket', ['AWAY-QB1'], 'AWAY'), null);
  });

  it('deep: passes to a DEEP route against her side; success = the offense failed (T2-14)', () => {
    const deep = c.pack.routes.find((r) => r.class === 'DEEP')!.id;
    const short = c.pack.routes.find((r) => r.class === 'SHORT')!.id;
    const p = (route: string) => pass({}, { pass: { pressured: false, targetRoute: route } });
    assert.equal(ownPlay(p(deep), 'deep', ['AWAY-S1'], 'AWAY', lookup), false);
    assert.equal(ownPlay(p(short), 'deep', ['AWAY-S1'], 'AWAY', lookup), null);
    assert.equal(ownPlay(p(deep), 'deep', ['HOME-S1'], 'HOME', lookup), null);
  });

  it('playAction and reader: the call decides whether the play is hers (T2-14)', () => {
    const pa = c.pack.offPlays.find((x) => x.family === 'PLAY_ACTION')!;
    const quick = c.pack.offPlays.find((x) => x.family === 'QUICK')!;
    const called = (play: string, defCall: Record<string, unknown>) =>
      ({
        ...(pass({}, {}) as object),
        offCall: { formation: 'X', play },
        defCall: { front: c.pack.defCalls[0]!.front, coverage: 'C3', ...defCall },
      }) as unknown as Parameters<typeof ownPlay>[0];
    assert.equal(ownPlay(called(pa.id, {}), 'playAction', ['HOME-QB1'], 'HOME', lookup), true);
    assert.equal(ownPlay(called(quick.id, {}), 'playAction', ['HOME-QB1'], 'HOME', lookup), null);
    // T2-16: the reader's plays are her dropbacks.
    const mine = {
      ...(called(quick.id, {}) as object),
      players: { passer: 'HOME-QB1', tacklers: [] },
    } as unknown as Parameters<typeof ownPlay>[0];
    assert.equal(ownPlay(mine, 'reader', ['HOME-QB1'], 'HOME', lookup), true);
    assert.equal(ownPlay(called(quick.id, {}), 'reader', ['HOME-QB1'], 'HOME', lookup), null);
  });

  it('rusher: every pass, success = her pressure or sack', () => {
    assert.equal(
      ownPlay(pass({ pressurer: 'AWAY-DE1' }, {}), 'rusher', ['AWAY-DE1'], 'AWAY'),
      true,
    );
    assert.equal(ownPlay(pass({}, {}), 'rusher', ['AWAY-DE1'], 'AWAY'), false);
    const sack = pass({ tacklers: ['AWAY-DE1'] }, { type: 'SACK', yards: -7 });
    assert.equal(ownPlay(sack, 'rusher', ['AWAY-DE1'], 'AWAY'), true);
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

describe('rusher-typed opponents (T2-10b)', () => {
  it('power rushers: PMV up and FMV down on DE, DT and OLB only', async () => {
    const { rusherTypedTeam } = await import('../lib/ability-ab.ts');
    const t = rusherTypedTeam('T', 'POWER');
    const de = t.players.find((p) => p.position === 'DE')!;
    assert.equal(de.attrs.PMV - de.attrs.FMV, 20);
    const cb = t.players.find((p) => p.position === 'CB')!;
    assert.equal(cb.attrs.PMV, cb.attrs.FMV);
    const f = rusherTypedTeam('T', 'FINESSE').players.find((p) => p.position === 'DT')!;
    assert.equal(f.attrs.FMV - f.attrs.PMV, 20);
  });
});
