/**
 * Play records, statistics, commentary and key plays (docs/03 §13; T1-21).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CommentarySchema, type Commentary } from '@etoile/content';
import {
  boxScore,
  passerRating,
  simulateMatch,
  standardTeam,
  type MatchResult,
  type PlayRecord,
} from '../../src/index.ts';
import { content } from '../support/content.ts';

const { pack, balance, rules } = content();
const commentary = CommentarySchema.parse(
  JSON.parse(
    readFileSync(new URL('../../../../content/commentary.ja.json', import.meta.url), 'utf8'),
  ),
);
const run = (seed: bigint, dict: Commentary = commentary): MatchResult =>
  simulateMatch({
    seed,
    rules,
    balance,
    commentary: dict,
    content: pack,
    home: standardTeam('HOME'),
    away: standardTeam('AWAY'),
    options: { playoff: false },
  });
const matches = [1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n].map((s) => run(s));
const all = matches.flatMap((m) => m.plays);
const snaps = all.filter((p) => (p.kind === 'RUN' || p.kind === 'PASS') && p.offCall);

describe('play records (docs/03 §13.1)', () => {
  it('runs and passes carry the offensive and defensive calls', () => {
    assert.ok(snaps.length > 500);
    for (const p of snaps) {
      assert.ok(pack.offPlays.some((x) => x.id === p.offCall!.play));
      assert.ok(pack.formations.some((f) => f.id === p.offCall!.formation));
      assert.ok(pack.fronts.some((f) => f.id === p.defCall!.front));
      if (p.offCall!.audibled) assert.ok(p.result.presnap?.audible?.to === p.offCall!.audibled);
      if (p.defCall!.disguisedAs) assert.ok(p.result.presnap?.disguised);
    }
  });

  it('players: passer and target on passes, carrier and tackler on runs, kicker on kicks', () => {
    for (const p of all) {
      const t = p.result.type;
      if (t === 'COMPLETE' || t === 'INCOMPLETE' || t === 'INTERCEPTION') {
        assert.ok(p.players.passer, `${p.no} ${t}`);
        // Throw-aways and hits while throwing reach nobody.
        if (p.result.pass?.catchResult) assert.ok(p.players.target, `${p.no} ${t}`);
      }
      if (t === 'INTERCEPTION') assert.ok(p.players.interceptor);
      if (t === 'SACK')
        assert.ok(p.players.pressurer && p.players.tacklers.includes(p.players.pressurer));
      if (p.kind === 'RUN' && (t === 'RUN' || t === 'RUN_LOSS')) assert.ok(p.players.carrier);
      if (p.kind === 'PUNT' || p.kind === 'FIELD_GOAL' || p.kind === 'KICKOFF')
        assert.ok(p.players.kicker);
    }
  });

  it('a pressure names the blocker(s) the pressurer beat, from the offense (T2-10b)', () => {
    let named = 0;
    for (const p of snaps) {
      const b = p.players.beaten;
      if (!p.players.pressurer) {
        assert.equal(b, undefined);
        continue;
      }
      if (!b) continue; // a free rusher
      named++;
      const prefix = p.offense === 'HOME' ? 'HOME-' : 'AWAY-';
      assert.ok(b.length >= 1 && b.every((id) => id.startsWith(prefix)), JSON.stringify(b));
    }
    assert.ok(named > 0);
  });

  it('a blitz pickup names the back (offense), the rusher (defense) and whether she held (T2-10d)', () => {
    let held = 0;
    let lost = 0;
    // Pickups are rare: more games than the other checks (T20-05).
    const extra = [9n, 10n, 11n, 12n, 13n, 14n, 15n, 16n].flatMap((s) => run(s).plays);
    for (const p of [...snaps, ...extra.filter((x) => x.kind === 'PASS' && x.offCall)]) {
      const pk = p.players.pickups;
      if (!pk) continue;
      assert.equal(p.kind, 'PASS');
      const [o, d] = p.offense === 'HOME' ? ['HOME-', 'AWAY-'] : ['AWAY-', 'HOME-'];
      for (const x of pk) {
        assert.ok(x.back.startsWith(o) && x.rusher.startsWith(d), JSON.stringify(x));
        if (x.held) held++;
        else lost++;
      }
      const ids = pk.map((x) => x.rusher);
      assert.deepEqual(ids, [...ids].sort());
    }
    assert.ok(held > 0 && lost > 0, `${held} / ${lost}`);
  });

  it('a run names every block battle: the rated blocker (offense), the defender and who won (T2-14)', () => {
    let won = 0;
    let lost = 0;
    for (const p of snaps) {
      const rb = p.players.runBlocks;
      if (!rb) continue;
      assert.equal(p.kind, 'RUN');
      const [o, d] = p.offense === 'HOME' ? ['HOME-', 'AWAY-'] : ['AWAY-', 'HOME-'];
      for (const b of rb) {
        assert.ok(b.blocker.startsWith(o) && b.defender.startsWith(d), JSON.stringify(b));
        if (b.won) won++;
        else lost++;
      }
    }
    assert.ok(won > 0 && lost > 0, `${won} / ${lost}`);
  });

  it('contacts list every tackle attempt (defense), the last tackler among them (T2-14)', () => {
    let runs = 0;
    let catches = 0;
    for (const p of snaps) {
      const c = p.players.contacts;
      if (!c) continue;
      const d = p.offense === 'HOME' ? 'AWAY-' : 'HOME-';
      assert.ok(c.length >= 1 && c.every((id) => id.startsWith(d)), JSON.stringify(c));
      const t = p.players.tacklers[0];
      if (t && p.result.type !== 'SACK') assert.ok(c.includes(t), `${t} in ${JSON.stringify(c)}`);
      if (p.kind === 'RUN') runs++;
      else catches++;
    }
    assert.ok(runs > 0 && catches > 0, `${runs} / ${catches}`);
  });

  it('a thrown ball names the route of its target (T2-14)', () => {
    let named = 0;
    for (const p of snaps) {
      const r = p.result.pass?.targetRoute;
      if (r === undefined) continue;
      named++;
      assert.ok(
        pack.routes.some((x) => x.id === r),
        r,
      );
      assert.ok(p.players.target !== undefined);
    }
    assert.ok(named > 0);
  });

  it('keyFactors are the biggest contributions (at most 5); probabilities include the catch on a throw', () => {
    for (const p of snaps) {
      assert.ok(p.keyFactors.length <= 5);
      for (let i = 1; i < p.keyFactors.length; i++)
        assert.ok(Math.abs(p.keyFactors[i - 1]!.logit) >= Math.abs(p.keyFactors[i]!.logit));
      if (p.result.type === 'COMPLETE')
        assert.ok(p.probabilities.catch! > 0 && p.probabilities.catch! < 1);
    }
  });

  it('key plays: scores, turnovers, big plays, 4th-down tries, Elite/Legendary by a principal', () => {
    const rarity = new Map(content().abilities.map((a) => [a.id, a.rarity]));
    for (const p of all) {
      const big = (p.kind === 'RUN' || p.kind === 'PASS') && Math.abs(p.result.yards) >= 20;
      const fourth = p.down === 4 && (p.kind === 'RUN' || p.kind === 'PASS');
      const who = p.players;
      const main = new Set(
        [who.passer, who.target, who.carrier, who.tacklers[0], who.pressurer, who.defender,
          who.interceptor, who.forcedFumble, who.kicker, who.returner], // prettier-ignore
      );
      const ability = p.abilities.some(
        (a) =>
          a.hook !== 'GAME_START' &&
          main.has(a.playerId) &&
          ['ELITE', 'LEGENDARY'].includes(rarity.get(a.abilityId) ?? ''),
      );
      const want =
        (p.result.points ?? 0) > 0 || p.result.turnover !== undefined || big || fourth || ability;
      assert.equal(p.isKeyPlay, want, `${p.no}`);
    }
  });
});

describe('statistics (docs/03 §13.4)', () => {
  it('passer rating: NFL formula, 158.3 at most', () => {
    assert.equal(
      Math.round(passerRating({ att: 20, comp: 15, yards: 250, td: 3, int: 0 }) * 10) / 10,
      156.3,
    );
    assert.ok(
      Math.abs(passerRating({ att: 10, comp: 10, yards: 200, td: 5, int: 0 }) - 158.3) < 0.1,
    );
    assert.equal(passerRating({ att: 0, comp: 0, yards: 0, td: 0, int: 0 }), 0);
  });

  it('individual totals add up to the team totals and to the match box', () => {
    for (const m of matches) {
      const s = boxScore(m.plays);
      for (const side of ['HOME', 'AWAY'] as const) {
        const team = s.teams[side];
        const mine = Object.entries(s.players).filter(([id]) => id.startsWith(side));
        const sum = (f: (x: (typeof s.players)[string]) => number) =>
          mine.reduce((t, [, x]) => t + f(x), 0);
        assert.equal(
          sum((x) => x.passing.yards),
          team.passYards,
        );
        assert.equal(
          sum((x) => x.passing.att),
          m.box[side].passAttempts,
        );
        assert.equal(
          sum((x) => x.passing.comp),
          m.box[side].completions,
        );
        assert.equal(
          sum((x) => x.receiving.rec),
          m.box[side].completions,
        );
        assert.equal(
          sum((x) => x.receiving.yards),
          team.passYards,
        );
        assert.equal(team.points, side === 'HOME' ? m.finalScore.home : m.finalScore.away);
        assert.ok(team.thirdDown.conv <= team.thirdDown.att);
        assert.ok(team.redZone.td <= team.redZone.trips);
      }
      const top = s.teams.HOME.possessionSeconds + s.teams.AWAY.possessionSeconds;
      assert.ok(top > 3000 && top <= 3600 + (m.overtime ? 600 : 0), `time of possession ${top}`);
      assert.deepEqual(m.stats, s, 'the match result carries the same statistics');
    }
  });

  it('defensive credit: every sack, interception and tackle has a defender', () => {
    for (const m of matches) {
      const s = boxScore(m.plays);
      for (const side of ['HOME', 'AWAY'] as const) {
        const def = side === 'HOME' ? 'AWAY' : 'HOME';
        const mine = Object.entries(s.players).filter(([id]) => id.startsWith(def));
        const sacks = mine.reduce((t, [, x]) => t + x.defense.sacks, 0);
        assert.equal(sacks, m.box[side].sacked);
        const ints = mine.reduce((t, [, x]) => t + x.defense.int, 0);
        assert.equal(ints, m.box[side].interceptionsThrown);
      }
    }
  });
});

describe('commentary (docs/03 §13.3)', () => {
  it('names the players and the down and distance', () => {
    const runs = all.filter(
      (p) => p.result.type === 'RUN' && p.kind === 'RUN' && p.players.carrier,
    );
    const named = runs.filter((p) =>
      p.text.includes(p.players.carrier!.replace(/^(HOME|AWAY)-/, '')),
    );
    assert.ok(named.length > runs.length * 0.9, `${named.length} of ${runs.length}`);
    assert.ok(snaps.some((p) => /\d(st|nd|rd|th)|1st|ダウン/.test(p.text)));
  });

  it('a variant whose variables are not known for the play is never used', () => {
    for (const p of all) assert.ok(!/\{\w+\}/.test(p.text), `${p.no}: ${p.text}`);
  });

  it('wording changes never change the match', () => {
    const plain: Commentary = {
      ...commentary,
      templates: Object.fromEntries(
        Object.entries(commentary.templates).map(([k, v]) => [k, [...v, `${k}`]]),
      ),
    };
    assert.equal(run(1n, plain).checksum, matches[0]!.checksum);
  });
});

const _unused: PlayRecord | undefined = undefined;
void _unused;
