/**
 * The year (T4-01): 「次へ進む」 through the off-season, the regular season, the playoffs and into
 * the next year, with the players of the week, the bracket, the champion and the awards.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { loadAwards, seasonGames, turnState } from '@etoile/persistence';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import { staffStatements } from './staff.ts';
import { content, economy } from './content.ts';
import type { JobResult, WorkerJob } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

async function newGame() {
  const store = browserSaveStore(await sqlJs);
  const db = store.executor;
  await runJob(
    { kind: 'newGame', masterSeed: '20270301', difficulty: 'VETERAN', now: '2027-03-01T10:00:00Z' },
    db,
  );
  // sql.js is synchronous: a turn is one long chain of microtasks, so let Vitest's own messages
  // through between jobs.
  const run = async <K extends WorkerJob['kind']>(job: Extract<WorkerJob, { kind: K }>) => {
    await new Promise((r) => setTimeout(r, 0));
    return (await runJob(job, db)) as Extract<JobResult, { kind: K }>;
  };
  return { db, run };
}

describe('the year (T4-01)', () => {
  it('cannot skip the user’s game; offseason turns move one at a time', async () => {
    const { db, run } = await newGame();
    expect((await turnState(db)).turnCode).toBe('O7');
    const d0 = (await run({ kind: 'dashboard' })).data;
    expect(d0.canAdvance).toBe(true);
    expect(d0.nextMatch?.thisTurn).toBe(false);
    const a = (await run({ kind: 'advanceTurn' })).data;
    expect(a).toMatchObject({ from: 'O7', to: 'O8', played: 0, phase: 'OFFSEASON' });
    await run({ kind: 'advanceTurn' });
    await run({ kind: 'advanceTurn' }); // P1 → W1
    const d1 = (await run({ kind: 'dashboard' })).data;
    expect(d1.turnCode).toBe('W1');
    if (d1.nextMatch?.thisTurn) {
      expect(d1.canAdvance).toBe(false);
      await expect(run({ kind: 'advanceTurn' })).rejects.toThrow();
    }
  }, 20_000);

  it(
    'a whole season: playoffs, champion, awards, the next year’s schedule',
    { timeout: 600_000 },
    async () => {
      const { db, run } = await newGame();
      const ovrSum = async (where: string) =>
        Number(
          (
            await db.query(
              `SELECT SUM(a.ovr) AS s FROM players p JOIN player_attributes a USING (player_id)
                WHERE p.status = 'ACTIVE' AND ${where}`,
            )
          )[0]!['s'],
        );
      const young0 = await ovrSum('p.birth_year >= (SELECT MAX(year) FROM seasons) - 23');
      // The expansion club (T6-01) has nobody who would lift an AI starter: any player will do.
      const tr = economy().trade as unknown as { proposalUpgrade: number };
      const upgrade = tr.proposalUpgrade;
      tr.proposalUpgrade = -99;
      for (let i = 0; i < 3; i++) await run({ kind: 'advanceTurn' });
      // W1 … W18 with the user's games simulated.
      for (let w = 1; w <= 18; w++) {
        const r = (await run({ kind: 'advanceTurn', auto: true })).data;
        expect(r.from).toBe(`W${w}`);
      }
      const st = await turnState(db);
      expect(st.turnCode).toBe('PO1');
      // AI clubs proposed trades to the user now and then (T4-07); unanswered ones expired.
      tr.proposalUpgrade = upgrade;
      const [offers] = await db.query("SELECT COUNT(*) AS n FROM trades WHERE status = 'EXPIRED'");
      expect(Number(offers!['n'])).toBeGreaterThan(0);
      let games = await seasonGames(db, st.seasonId);
      expect(games.filter((g) => g.kind === 'REGULAR' && g.status === 'FINAL')).toHaveLength(272);
      expect(games.filter((g) => g.turnCode === 'PO1')).toHaveLength(6);
      const weekly = (await loadAwards(db, st.seasonId)).filter((a) => a.type === 'POW_OFF');
      expect(weekly).toHaveLength(18);
      for (const [code, n] of [
        ['PO1', 4],
        ['PO2', 2],
        ['PO3', 1],
      ] as const) {
        const r = (await run({ kind: 'advanceTurn', auto: true })).data;
        expect(r.from).toBe(code);
        games = await seasonGames(db, st.seasonId);
        expect(games.filter((g) => g.turnCode === r.to)).toHaveLength(n);
      }
      const bowl = (await run({ kind: 'advanceTurn', auto: true })).data;
      expect(bowl).toMatchObject({ from: 'PO4', to: 'O1', newYear: true, year: st.year + 1 });
      expect(bowl.champion).toBeTruthy();
      const next = await turnState(db);
      expect(next).toMatchObject({ seasonId: st.seasonId + 1, turnCode: 'O1', year: st.year + 1 });
      expect(next.turnIndex).toBe(31); // O1 of the second year (O1 of the first is 0)
      // The season's goal (T19-01): 3 wins in the first year; met → the reward and the next tier,
      // missed → the same tier again.
      const goals = await db.query('SELECT year, tier, result, met_turn, playoffs, rewarded FROM season_goals ORDER BY year');
      expect(goals.map((g) => [g['year'], g['tier']])).toEqual([
        [st.year, 'WINS3'],
        [st.year + 1, goals[0]!['result'] === 'MET' ? 'WINNING' : 'WINS3'],
      ]);
      const [rec] = await db.query(
        `SELECT SUM((m.home_team_id = t.team_id AND m.home_score > m.away_score) OR (m.away_team_id = t.team_id AND m.away_score > m.home_score)) AS w
           FROM matches m JOIN teams t ON t.is_user = 1 WHERE m.season_id = ? AND m.kind = 'REGULAR' AND (m.home_team_id = t.team_id OR m.away_team_id = t.team_id)`,
        [st.seasonId],
      );
      expect(goals[0]!['result']).toBe(Number(rec!['w']) >= 3 ? 'MET' : 'MISSED');
      expect(Number(goals[0]!['rewarded'])).toBe(goals[0]!['result'] === 'MET' ? 1 : 0);
      if (goals[0]!['result'] === 'MET') expect(String(goals[0]!['met_turn'])).toMatch(/^W\d+$/);
      expect(goals[0]!['playoffs']).not.toBeNull();
      const now = (await run({ kind: 'stage' })).data.goals!;
      expect(now.season).toMatchObject({ year: st.year + 1, tier: goals[1]!['tier'], current: 0 });
      // The club's walk (T19-03): a row a year of the save, the finished one's record from the history.
      const tl = (await run({ kind: 'history' })).data.timeline;
      expect(tl.map((y) => [y.year, y.current])).toEqual([
        [st.year, false],
        [st.year + 1, true],
      ]);
      expect(tl[0]!.record.wins).toBe(Number(rec!['w']));
      expect(tl[0]!.place).toBeGreaterThan(0);
      expect(tl[0]!.goal).toEqual({ tier: 'WINS3', result: goals[0]!['result'] });
      expect(tl[1]!.goal).toEqual({ tier: goals[1]!['tier'] });
      const [season] = await db.query(
        'SELECT champion_team_id, runner_up_team_id FROM seasons WHERE season_id = ?',
        [st.seasonId],
      );
      expect(season?.['champion_team_id']).not.toBeNull();
      // The money (T4-10): a full year booked for every club; the champion's prizes.
      const nets = await db.query(
        `SELECT t.abbr, l.team_id, SUM(l.amount_m) AS net,
                SUM(CASE WHEN l.category = 'MEDIA' THEN l.amount_m ELSE 0 END) AS media,
                SUM(CASE WHEN l.category = 'PRIZE' THEN l.amount_m ELSE 0 END) AS prize,
                SUM(CASE WHEN l.category = 'TICKETS' THEN l.amount_m ELSE 0 END) AS tickets,
                SUM(CASE WHEN l.category = 'MERCH' THEN l.amount_m ELSE 0 END) AS merch,
                SUM(CASE WHEN l.category = 'SPONSOR' THEN l.amount_m ELSE 0 END) AS sponsor,
                SUM(CASE WHEN l.category = 'SALARY' THEN l.amount_m ELSE 0 END) AS salary,
                SUM(CASE WHEN l.category = 'SHARING' THEN l.amount_m ELSE 0 END) AS sharing
           FROM finance_ledger l JOIN teams t USING (team_id) WHERE l.season_id = ? GROUP BY l.team_id ORDER BY net`,
        [st.seasonId],
      );
      expect(nets).toHaveLength(32);
      for (const r of nets) expect(Number(r['media'])).toBeCloseTo(115, 1);
      // The revenue sharing (T4-17) nets to zero over the league and evens the clubs out.
      expect(nets.reduce((t, r) => t + Number(r['sharing']), 0)).toBeCloseTo(0, 1);
      const gate = (r: (typeof nets)[number]) => Number(r['tickets']) + Number(r['merch']) + Number(r['sponsor']);
      const richest = nets.reduce((a, b) => (gate(b) > gate(a) ? b : a));
      expect(Number(richest['sharing'])).toBeLessThan(0);
      const champ = nets.find((r) => r['team_id'] === season?.['champion_team_id'])!;
      expect(Number(champ['prize'])).toBeCloseTo(30, 1);
      if (process.env['FINANCE_REPORT']) console.log(JSON.stringify(nets.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 10) / 10 : v])))));
      const mean = nets.reduce((t, r) => t + Number(r['net']), 0) / nets.length;
      // The first season starts at O7 (the off-season's costs only from there): above the full
      // year's balance, which `pnpm league-sim` checks (T4-14).
      expect(mean).toBeGreaterThan(0);
      expect(mean).toBeLessThan(35);
      const awards = await loadAwards(db, st.seasonId);
      for (const type of ['MVP', 'OPOY', 'DPOY', 'COACH', 'BOWL_MVP'])
        expect(
          awards.some((a) => a.type === type),
          type,
        ).toBe(true);
      expect(awards.filter((a) => a.type === 'ALL_LEAGUE_1')).toHaveLength(24);
      expect(
        (await seasonGames(db, next.seasonId)).filter((g) => g.kind === 'REGULAR'),
      ).toHaveLength(272);
      // T4-03: the young grew over the season; every player has caps; condition and morale moved.
      expect(await ovrSum(`p.birth_year >= ${st.year - 23}`)).toBeGreaterThan(young0);
      const [caps] = await db.query(
        `SELECT COUNT(*) AS n FROM players p LEFT JOIN player_attribute_caps c USING (player_id)
          WHERE p.status = 'ACTIVE' AND c.player_id IS NULL`,
      );
      expect(Number(caps!['n'])).toBe(0);
      const [moved] = await db.query(
        "SELECT COUNT(*) AS n FROM players WHERE condition <> 'NORMAL' OR morale <> 60",
      );
      expect(Number(moved!['n'])).toBeGreaterThan(100);
      // O1: the year's decline, the history and retirements. The generated league's oldest are 32–33
      // (a retirement chance well under 1%), so one AI player is made 38, the age that always retires.
      await db.execBatch([
        {
          sql: `UPDATE players SET birth_year = ? WHERE player_id =
                  (SELECT MIN(player_id) FROM players WHERE status = 'ACTIVE' AND team_id IN (SELECT team_id FROM teams WHERE is_user = 0))`,
          params: [next.year - content().development.retirement.maxAge],
        },
      ]);
      const o1 = (await run({ kind: 'advanceTurn' })).data;
      expect(o1.from).toBe('O1');
      const [hist] = await db.query(
        'SELECT COUNT(*) AS n FROM player_attribute_history WHERE season_id = ?',
        [next.seasonId],
      );
      expect(Number(hist!['n'])).toBeGreaterThan(1000);
      const [gone] = await db.query(
        "SELECT COUNT(*) AS n, MIN(team_id) AS t FROM players WHERE status = 'RETIRED'",
      );
      expect(Number(gone!['n'])).toBeGreaterThan(0);
      expect(gone!['t']).toBeNull();
      // T4-05: at O2, re-sign one expiring player at the ask; the rest of the user's expiring
      // players leave as free agents after O2.
      const k = (await run({ kind: 'contracts' })).data;
      expect(k.turnCode).toBe('O2');
      expect(k.cap).toBe(164.8);
      const expiring = k.players.filter((p) => p.yearsLeft === 0);
      expect(expiring.length).toBeGreaterThan(0);
      const keep = expiring[0]!;
      const yes = (
        await run({ kind: 'negotiate', player: keep.id, offer: { salary: keep.ask!, years: keep.age <= 25 ? 4 : keep.age <= 29 ? 3 : keep.age <= 31 ? 2 : 1, guarantee: 50 } })
      );
      expect(yes.answer.kind).toBe('ACCEPT');
      expect(yes.data.players.find((p) => p.id === keep.id)!.yearsLeft).toBeGreaterThan(0);
      await run({ kind: 'advanceTurn' }); // O2 → O3
      const k2 = (await run({ kind: 'contracts' })).data;
      expect(k2.players.some((p) => p.yearsLeft === 0)).toBe(false);
      expect(k2.players.some((p) => p.id === keep.id)).toBe(true);
      const [fa] = await db.query("SELECT COUNT(*) AS n FROM players WHERE status = 'FA'");
      expect(Number(fa!['n'])).toBeGreaterThanOrEqual(expiring.length - 1);
      const d = (await run({ kind: 'dashboard' })).data;
      expect(d.year).toBe(st.year + 1);
      expect(d.user.wins + d.user.losses).toBe(0);
      expect(d.awards.some((a) => a.type === 'MVP')).toBe(true);
    },
  );
});

describe('the week (T4-02)', () => {
  it(
    'injured players miss their weeks; chemistry moves after the games',
    { timeout: 120_000 },
    async () => {
      const { db, run } = await newGame();
      for (let i = 0; i < 3; i++) await run({ kind: 'advanceTurn' });
      const chem0 = await db.query(
        'SELECT SUM(value) AS s, MAX(updated_turn_index) AS t FROM chemistry',
      );
      let injured: readonly Readonly<Record<string, unknown>>[] = [];
      let w = 0;
      while (injured.length === 0 && w < 6) {
        await run({ kind: 'advanceTurn', auto: true });
        w++;
        injured = await db.query(
          'SELECT player_id, return_turn_index FROM injuries WHERE resolved = 0 ORDER BY injury_id',
        );
      }
      expect(injured.length).toBeGreaterThan(0);
      const chem1 = await db.query(
        'SELECT SUM(value) AS s, MAX(updated_turn_index) AS t FROM chemistry',
      );
      expect(chem1[0]!['s']).not.toBe(chem0[0]!['s']);
      expect(Number(chem1[0]!['t'])).toBeGreaterThan(Number(chem0[0]!['t']));
      // The injured player does not play the next turn.
      const st = await turnState(db);
      const out = injured.find((i) => Number(i['return_turn_index']) > st.turnIndex)!;
      await run({ kind: 'advanceTurn', auto: true });
      const [played] = await db.query(
        `SELECT COUNT(*) AS n FROM match_player_stats s JOIN matches m USING (match_id)
        WHERE s.player_id = ? AND m.turn_code = ?`,
        [Number(out['player_id']), st.turnCode],
      );
      expect(Number(played!['n'])).toBe(0);
    },
  );
});

describe('practice (T4-04)', () => {
  it(
    'the plan and menus are saved, and the week uses them',
    { timeout: 300_000 },
    async () => {
      const { db, run } = await newGame();
      for (let i = 0; i < 3; i++) await run({ kind: 'advanceTurn' }); // → W1
      const d0 = (await run({ kind: 'practice' })).data;
      expect(d0.players.length).toBeGreaterThan(40);
      expect(d0.plan.auto).toBe(true);
      const wr = d0.players.find((p) => p.position === 'WR')!;
      const qb = d0.players.find((p) => p.position === 'QB')!;
      const [fit0] = await db.query(
        "SELECT proficiency FROM player_position_fit WHERE player_id = ? AND position = 'CB'",
        [wr.id],
      );
      const chem0 = await db.query("SELECT SUM(value) AS s FROM chemistry WHERE kind = 'PASS'");
      const [pts0] = await db.query("SELECT points FROM practice_levels l JOIN save_meta m ON m.user_team_id = l.team_id WHERE l.unit = 'PASS_GAME'");
      const d1 = (
        await run({
          kind: 'savePractice',
          plan: { intensity: 'HARD', unit: 'PASS_GAME', auto: false },
          menus: [
            { id: wr.id, menu: 'CONVERT', target: 'CB' },
            { id: qb.id, menu: 'REST' },
          ],
        })
      ).data;
      expect(d1.plan).toMatchObject({ intensity: 'HARD', unit: 'PASS_GAME', auto: false });
      // The units' buttons (T12-04): six, with the unit's faces and the others giving up experience.
      expect(d1.units.map((u) => u.unit)).toEqual(['PASS_GAME', 'RUN_GAME', 'PASS_RUSH', 'COVERAGE', 'KICKING', 'REST']);
      const pass = d1.units[0]!;
      expect(pass.level).toBe(1);
      expect(pass.faces.length).toBeGreaterThan(0);
      expect(pass.byIntensity.NORMAL.unit).toBeGreaterThan(pass.byIntensity.NORMAL.others);
      expect(d1.units[5]!.byIntensity.NORMAL).toMatchObject({ unit: 0, others: 0 });
      expect(d1.units[5]!.byIntensity.NORMAL.fatigue).toBeLessThan(0);
      expect(d1.players.find((p) => p.id === wr.id)).toMatchObject({ menu: 'CONVERT', target: 'CB', auto: false });
      expect(d1.players.find((p) => p.id === qb.id)!.expected).toBe(0);
      await run({ kind: 'advanceTurn', auto: true });
      const [fit1] = await db.query(
        "SELECT proficiency FROM player_position_fit WHERE player_id = ? AND position = 'CB'",
        [wr.id],
      );
      expect(Number(fit1!['proficiency'])).toBeGreaterThan(Number(fit0?.['proficiency'] ?? 0));
      const chem1 = await db.query("SELECT SUM(value) AS s FROM chemistry WHERE kind = 'PASS'");
      expect(Number(chem1[0]!['s'])).toBeGreaterThan(Number(chem0[0]!['s']));
      // A week of the unit: its practice points.
      const [pts] = await db.query("SELECT points FROM practice_levels l JOIN save_meta m ON m.user_team_id = l.team_id WHERE l.unit = 'PASS_GAME'");
      expect(Number(pts!['points'])).toBe(Number(pts0?.['points'] ?? 0) + 1);
      // The plan holds the next week; back to the coach.
      const d2 = (await run({ kind: 'practice' })).data;
      expect(d2.plan.intensity).toBe('HARD');
      await run({ kind: 'savePractice', plan: { ...d2.plan, auto: true }, menus: [{ id: wr.id, menu: null }] });
      const d3 = (await run({ kind: 'practice' })).data;
      expect(d3.plan.auto).toBe(true);
      expect(d3.players.find((p) => p.id === wr.id)!.auto).toBe(true);
    },
  );
});

describe('contracts (T4-05)', () => {
  it('a new league has contracts under the cap; a release leaves dead money', async () => {
    const { db, run } = await newGame();
    const k = (await run({ kind: 'contracts' })).data;
    expect(k.cap).toBe(160);
    expect(k.payroll).toBeLessThanOrEqual(160 * 0.9 + 0.5);
    expect(k.players.length).toBeGreaterThan(40);
    const [over] = await db.query(
      `SELECT MAX(s) AS m FROM (SELECT SUM(salary_m) AS s FROM contracts WHERE status = 'ACTIVE' GROUP BY team_id)`,
    );
    expect(Number(over!['m'])).toBeLessThanOrEqual(144.5);
    const p = k.players.find((x) => x.yearsLeft >= 2)!;
    const after = (await run({ kind: 'releasePlayer', player: p.id })).data;
    expect(after.players.some((x) => x.id === p.id)).toBe(false);
    expect(after.dead).toBeCloseTo(p.dead.now, 2);
    expect(after.payroll).toBeCloseTo(k.payroll - p.salary, 2);
    await expect(run({ kind: 'negotiate', player: k.players[0]!.id, offer: { salary: 5, years: 2, guarantee: 50 } })).rejects.toThrow();
  });
});

describe('free agency (T4-06)', () => {
  it('outside O3–O4 a free agent answers at once; at O3 sealed bids are decided at the turn’s end', { timeout: 300_000 }, async () => {
    const { db, run } = await newGame();
    // Free agents: release two of the user's players and set free ten AI players.
    const k = (await run({ kind: 'contracts' })).data;
    const [a, b2] = k.players.filter((p) => p.yearsLeft >= 1).slice(-2);
    await run({ kind: 'releasePlayer', player: a!.id });
    await run({ kind: 'releasePlayer', player: b2!.id });
    await db.execBatch([
      { sql: `UPDATE contracts SET status = 'RELEASED' WHERE player_id IN (SELECT player_id FROM players WHERE team_id = 2 ORDER BY player_id LIMIT 10)` },
      { sql: `UPDATE players SET status = 'FA', team_id = NULL WHERE player_id IN (SELECT player_id FROM players WHERE team_id = 2 ORDER BY player_id LIMIT 10)` },
    ]);
    const f0 = (await run({ kind: 'freeAgents' })).data;
    expect(f0.bidding).toBe(false);
    expect(f0.players).toHaveLength(12);
    const back = f0.players.find((p) => p.id === a!.id)!;
    const now = await run({ kind: 'faOffer', player: back.id, offer: { salary: back.ask, years: back.years, guarantee: 50 } });
    expect(now.answer?.kind).toBe('ACCEPT');
    expect(now.data.players.some((p) => p.id === back.id)).toBe(false);
    // O3: a sealed offer well over the ask wins; AI clubs bid for their needs.
    await db.execBatch([{ sql: "UPDATE save_meta SET turn_code = 'O3', turn_index = 2" }]);
    const f1 = (await run({ kind: 'freeAgents' })).data;
    expect(f1.bidding).toBe(true);
    const target = f1.players[0]!;
    const sent = await run({ kind: 'faOffer', player: target.id, offer: { salary: Math.min(f1.space, target.ask * 1.3), years: target.years, guarantee: 80 } });
    expect(sent.answer).toBeUndefined();
    expect(sent.data.players.find((p) => p.id === target.id)!.offer).toBeTruthy();
    const r = (await run({ kind: 'advanceTurn' })).data;
    expect(r.from).toBe('O3');
    expect(r.signed).toContain(target.name);
    const [left] = await db.query("SELECT COUNT(*) AS n FROM players WHERE status = 'FA'");
    expect(Number(left!['n'])).toBeLessThan(10);
    const [won] = await db.query("SELECT COUNT(*) AS n FROM fa_offers WHERE status = 'WON'");
    expect(Number(won!['n'])).toBe(1);
  });
});


describe('trades (T4-07)', () => {
  it('the AI’s meter, a refusal, a deal carried out; proposals expire after a turn', { timeout: 300_000 }, async () => {
    const { db, run } = await newGame();
    const d0 = (await run({ kind: 'trade' })).data;
    expect(d0.open).toBe(true);
    const partner = d0.partner.team;
    expect(d0.partner.players.filter((p) => p.untouchable)).toHaveLength(2);
    // Their worst player for our best: a yes.
    const best = d0.user.players[0]!;
    const theirs = [...d0.partner.players].sort((a, b) => a.value - b.value || a.id - b.id)[0]!;
    const meter = (await run({ kind: 'tradeEvaluate', partner, give: [best.id], get: [theirs.id] })).verdict;
    // The other way round: a no, with its reasons.
    const no = await run({ kind: 'tradePropose', partner, give: [d0.user.players.at(-1)!.id], get: [d0.partner.players.find((p) => !p.untouchable)!.id] });
    if (!no.verdict.accept) expect(no.verdict.reasons.length).toBeGreaterThan(0);
    expect(meter.accept).toBe(true);
    const yes = await run({ kind: 'tradePropose', partner, give: [best.id], get: [theirs.id] });
    expect(yes.verdict.accept).toBe(true);
    expect(yes.data.user.players.some((p) => p.id === theirs.id)).toBe(true);
    expect(yes.data.partner.players.some((p) => p.id === best.id)).toBe(true);
    const [c] = await db.query("SELECT t.abbr FROM contracts c JOIN teams t USING (team_id) WHERE c.player_id = ? AND c.status = 'ACTIVE'", [best.id]);
    expect(c!['abbr']).toBe(partner);
    const [jersey] = await db.query('SELECT jersey_no FROM players WHERE player_id = ?', [theirs.id]);
    expect(jersey!['jersey_no']).not.toBeNull();
    // Untouchables cannot be had.
    const star = yes.data.partner.players.find((p) => p.untouchable)!;
    const u = (await run({ kind: 'tradeEvaluate', partner, give: [], get: [star.id] })).verdict;
    expect(u.reasons).toContain('UNTOUCHABLE');
    // Draft picks (T4-08): next year's seven each; a first-rounder buys a backup.
    expect(yes.data.user.picks).toHaveLength(7);
    const first = yes.data.user.picks.find((k) => k.round === 1)!;
    const backup = [...yes.data.partner.players].filter((p) => !p.untouchable).sort((a, b) => a.value - b.value)[0]!;
    const pk = await run({ kind: 'tradePropose', partner, give: [], get: [backup.id], givePicks: [first.id] });
    expect(pk.verdict.accept).toBe(true);
    expect(pk.data.partner.picks.some((k) => k.id === first.id)).toBe(true);
    expect(pk.data.user.picks).toHaveLength(6);
    // An AI proposal waiting this turn can be answered; at the turn's end it expires.
    await run({ kind: 'advanceTurn' });
    const st = await turnState(db);
    const other = yes.data.clubs.find((x) => x !== partner)!;
    const them = (await run({ kind: 'trade', partner: other })).data;
    const ids = (await db.query('SELECT abbr, team_id FROM teams')).reduce<Record<string, number>>((m, r) => ({ ...m, [String(r['abbr'])]: Number(r['team_id']) }), {});
    await db.execBatch([
      {
        sql: `INSERT INTO trades (season_id, turn_index, team_a_id, team_b_id, proposed_by, status, ai_eval_json) VALUES (?, ?, ?, ?, ?, 'PROPOSED', '{}')`,
        params: [st.seasonId, st.turnIndex, ids[other]!, ids[them.user.team]!, ids[other]!],
      },
      { sql: "INSERT INTO trade_assets (trade_id, side, asset_type, player_id) VALUES ((SELECT MAX(trade_id) FROM trades), 'A', 'PLAYER', ?)", params: [them.partner.players.at(-1)!.id] },
      { sql: "INSERT INTO trade_assets (trade_id, side, asset_type, player_id) VALUES ((SELECT MAX(trade_id) FROM trades), 'B', 'PLAYER', ?)", params: [them.user.players.at(-1)!.id] },
    ]);
    const shown = (await run({ kind: 'trade', partner: other })).data;
    const mine = shown.proposals.find((x) => x.from === other && x.give[0]?.id === them.partner.players.at(-1)!.id)!;
    expect(mine).toBeTruthy();
    const answered = (await run({ kind: 'tradeRespond', trade: mine.id, accept: false })).data;
    expect(answered.proposals).toHaveLength(shown.proposals.length - 1);
    await run({ kind: 'advanceTurn' });
    const [left] = await db.query("SELECT COUNT(*) AS n FROM trades WHERE status = 'PROPOSED' AND turn_index <= ?", [st.turnIndex]);
    expect(Number(left!['n'])).toBe(0);
    // At W12 the window is shut.
    await db.execBatch([{ sql: "UPDATE save_meta SET turn_code = 'W12'" }]);
    expect((await run({ kind: 'trade' })).data.open).toBe(false);
    await expect(run({ kind: 'tradePropose', partner, give: [], get: [theirs.id] })).rejects.toThrow();
  });
});

describe('AI–AI trades and the news (T4-16)', () => {
  it('contenders buy from rebuilding clubs around the draft; both sides move; the news shows it', { timeout: 300_000 }, async () => {
    const { db, run } = await newGame();
    const st = await turnState(db);
    const user = (await run({ kind: 'trade' })).data.user.team;
    const clubs = (await db.query('SELECT abbr FROM teams WHERE abbr <> ? ORDER BY abbr', [user])).map((r) => String(r['abbr']));
    await db.execBatch([
      { sql: "UPDATE save_meta SET turn_code = 'O5'" },
      ...clubs.map((abbr, i) => ({
        sql: 'UPDATE teams SET ai_mode = ?, ai_mode_since = ? WHERE abbr = ?',
        params: [i % 2 === 0 ? 'CONTEND' : 'REBUILD', st.year, abbr],
      })),
    ]);
    await run({ kind: 'advanceTurn' });
    const deals = await db.query(
      `SELECT r.trade_id, a.abbr AS a, b.abbr AS b, a.ai_mode AS am, b.ai_mode AS bm FROM trades r
         JOIN teams a ON a.team_id = r.team_a_id JOIN teams b ON b.team_id = r.team_b_id WHERE r.status = 'ACCEPTED'`,
    );
    expect(deals.length).toBeGreaterThan(0);
    for (const d of deals) {
      expect([d['a'], d['b']]).not.toContain(user);
      expect(d['am']).toBe('CONTEND');
      expect(d['bm']).toBe('REBUILD');
      // The seller's player is with the buyer, contract and all.
      const [got] = await db.query(
        `SELECT p.team_id = c.team_id AS same, t.abbr FROM trade_assets x JOIN players p USING (player_id) JOIN teams t ON t.team_id = p.team_id
           JOIN contracts c ON c.player_id = p.player_id AND c.status = 'ACTIVE' WHERE x.trade_id = ? AND x.side = 'B'`,
        [Number(d['trade_id'])],
      );
      expect(got!['abbr']).toBe(d['a']);
      expect(Number(got!['same'])).toBe(1);
    }
    // Each club made at most one deal this turn.
    const teams = deals.flatMap((d) => [d['a'], d['b']]);
    expect(new Set(teams).size).toBe(teams.length);
    const dash = (await run({ kind: 'dashboard' })).data;
    expect(dash.news.length).toBe(Math.min(8, deals.length));
    const first = dash.news[0]!;
    if (first.kind !== 'TRADE') throw new Error('not a trade');
    expect(first.turnCode).toBe('O5');
    expect(first.bGave.length).toBe(1);
    expect(dash.news.every((n) => !n.user)).toBe(true);
  });
});

describe('scouting and the draft (T4-08)', () => {
  it('scouts raise levels; the board; AI picks to the user, the user picks, O6 ends the draft; UDFA; P1', { timeout: 300_000 }, async () => {
    const { db, run } = await newGame();
    const s0 = (await run({ kind: 'scouting' })).data;
    const st0 = await turnState(db);
    expect(s0.year).toBe(st0.year + 1);
    expect(s0.prospects).toHaveLength(560);
    expect(s0.prospects.every((p) => p.level === 0 && p.ovr === undefined)).toBe(true);
    expect(s0.scouts.map((x) => x.target.type)).toEqual(['AUTO', 'AUTO']);
    const target = s0.prospects.find((p) => !p.udfa)!;
    const s1 = (await run({ kind: 'saveScouts', scouts: [{ slot: 1, target: { type: 'PLAYER', value: String(target.id) } }, { slot: 2, target: { type: 'REGION', value: 'QC' } }] })).data;
    expect(s1.scouts[0]!.target).toEqual({ type: 'PLAYER', value: String(target.id) });
    await run({ kind: 'advanceTurn' });
    const s2 = (await run({ kind: 'scouting' })).data;
    const t2 = s2.prospects.find((p) => p.id === target.id)!;
    expect(t2.level).toBe(1);
    expect(t2.ovr![1] - t2.ovr![0]).toBe(16);
    expect(s2.prospects.filter((p) => p.region === 'QC' && p.id !== target.id).every((p) => p.toNext < 10)).toBe(true);
    // L3: the potential and the abilities.
    await db.execBatch([{ sql: 'UPDATE scouting_knowledge SET points = 85, level = 3 WHERE player_id = ?', params: [target.id] }]);
    const t3 = (await run({ kind: 'scouting' })).data.prospects.find((p) => p.id === target.id)!;
    expect(t3.potential).toHaveLength(2);
    expect(t3.ovr![1] - t3.ovr![0]).toBe(4);
    // The board puts players first.
    const other = s2.prospects.find((p) => p.id !== target.id && !p.udfa)!;
    const b = (await run({ kind: 'saveBoard', players: [other.id, target.id] })).data;
    expect(b.prospects.slice(0, 2).map((p) => p.id)).toEqual([other.id, target.id]);
    // Before O6: the user's picks, order open.
    const d0 = (await run({ kind: 'draft' })).data;
    expect(d0.live).toBe(false);
    expect(d0.mine).toHaveLength(7);
    // Next year's O6.
    await db.execBatch([
      { sql: 'INSERT INTO seasons (season_id, league_id, year, salary_cap_m, cap_floor_m) SELECT 2, league_id, year + 1, salary_cap_m, cap_floor_m FROM seasons WHERE season_id = 1' },
      { sql: "UPDATE save_meta SET current_season_id = 2, turn_code = 'O6', turn_index = 36" },
    ]);
    const d1 = (await run({ kind: 'draft' })).data;
    expect(d1.live).toBe(true);
    expect(d1.picks).toHaveLength(224);
    expect(d1.picks.map((p) => p.overall)).toEqual(Array.from({ length: 224 }, (_, i) => i + 1));
    const d2 = (await run({ kind: 'draftAdvance' })).data;
    expect(d2.userOnClock).toBe(true);
    expect(d2.clock!.team).toBe(d2.user);
    const before = d2.picks.filter((p) => p.player).length;
    expect(before).toBe(d2.clock!.overall - 1);
    const choice = d2.available.find((p) => !p.udfa)!;
    const d3 = (await run({ kind: 'draftPick', player: choice.id })).data;
    expect(d3.picks.find((p) => p.overall === d2.clock!.overall)!.player!.id).toBe(choice.id);
    const [c] = await db.query("SELECT type, years, salary_m FROM contracts WHERE player_id = ? AND status = 'ACTIVE'", [choice.id]);
    expect(c).toMatchObject({ type: 'ROOKIE', years: 4 });
    // Advancing finishes it: every pick made, the rest free agents.
    await run({ kind: 'advanceTurn' });
    const [made] = await db.query('SELECT COUNT(*) AS n FROM draft_picks WHERE year = ? AND player_id IS NOT NULL', [s0.year]);
    expect(Number(made!['n'])).toBe(224);
    const [mine] = await db.query("SELECT COUNT(*) AS n FROM players p JOIN save_meta m ON m.user_team_id = p.team_id WHERE p.draft_season_id = 2");
    expect(Number(mine!['n'])).toBe(7);
    const fa = (await run({ kind: 'freeAgents' })).data;
    expect(fa.players.length).toBeGreaterThanOrEqual(336);
    // The next class is there for O7.
    expect((await run({ kind: 'scouting' })).data.year).toBe(s0.year + 1);
    // P1: the unsigned rookies leave.
    await db.execBatch([{ sql: "UPDATE save_meta SET turn_code = 'P1', turn_index = 38" }]);
    await run({ kind: 'advanceTurn' });
    const [left] = await db.query("SELECT COUNT(*) AS n FROM players p JOIN prospects x USING (player_id) WHERE x.draft_year = ? AND p.status = 'FA'", [s0.year]);
    expect(Number(left!['n'])).toBe(0);
  });
});

describe('the AI GM (T4-09)', () => {
  it('UDFA at O7, the O8 cutdown to 46 + 6, AI depth charts, holes filled, the practice squad', { timeout: 300_000 }, async () => {
    const { db, run } = await newGame();
    const s0 = (await run({ kind: 'scouting' })).data;
    await db.execBatch([
      { sql: 'INSERT INTO seasons (season_id, league_id, year, salary_cap_m, cap_floor_m) SELECT 2, league_id, year + 1, salary_cap_m, cap_floor_m FROM seasons WHERE season_id = 1' },
      { sql: "UPDATE save_meta SET current_season_id = 2, turn_code = 'O6', turn_index = 36" },
    ]);
    await run({ kind: 'advanceTurn' }); // the draft
    const before = (await run({ kind: 'contracts' })).data;
    expect(before.roster.n).toBeGreaterThan(46);
    // The user's practice squad: a young player there and back.
    const kid = before.players.find((p) => p.age <= 25 && !p.practice)!;
    const ps = (await run({ kind: 'setPractice', player: kid.id, on: true })).data;
    expect(ps.players.find((p) => p.id === kid.id)!.practice).toBe(true);
    expect(ps.roster.practice).toBe(1);
    const [dc] = await db.query('SELECT COUNT(*) AS n FROM depth_charts WHERE player_id = ?', [kid.id]);
    expect(Number(dc!['n'])).toBe(0);
    const back = (await run({ kind: 'setPractice', player: kid.id, on: false })).data;
    expect(back.players.find((p) => p.id === kid.id)!.practice).toBe(false);
    // An AI club short of WRs at O7 signs undrafted rookies.
    const [ai] = await db.query("SELECT t.team_id, t.abbr FROM teams t JOIN save_meta m ON m.user_team_id <> t.team_id ORDER BY t.team_id LIMIT 1");
    const aid = Number(ai!['team_id']);
    await db.execBatch([
      { sql: "UPDATE contracts SET status = 'RELEASED' WHERE status = 'ACTIVE' AND player_id IN (SELECT player_id FROM players WHERE team_id = ? AND position = 'WR')", params: [aid] },
      { sql: "UPDATE players SET status = 'FA', team_id = NULL WHERE team_id = ? AND position = 'WR'", params: [aid] },
    ]);
    await run({ kind: 'advanceTurn' }); // O7
    const [wr] = await db.query(
      "SELECT COUNT(*) AS n FROM players p JOIN prospects x USING (player_id) WHERE p.team_id = ? AND p.position = 'WR' AND x.draft_year = ? AND p.draft_round IS NULL",
      [aid, s0.year],
    );
    expect(Number(wr!['n'])).toBeGreaterThan(0);
    // O8: everybody to 46 (+6); the user's club automatically, with the names.
    const cut = (await run({ kind: 'advanceTurn' })).data;
    expect(cut.from).toBe('O8');
    expect(cut.cutdown!.released.length + cut.cutdown!.practice.length).toBeGreaterThan(0);
    const sizes = await db.query(
      "SELECT team_id, SUM(status = 'ACTIVE') AS a, SUM(status = 'PRACTICE') AS p FROM players WHERE team_id IS NOT NULL GROUP BY team_id",
    );
    for (const r of sizes) {
      expect(Number(r['a'])).toBeLessThanOrEqual(46);
      expect(Number(r['p'])).toBeLessThanOrEqual(6);
    }
    // The automatic cutdown keeps the user's main characters on the active roster (T7-16).
    const mains = await db.query(
      "SELECT p.status, p.team_id = (SELECT user_team_id FROM save_meta) AS mine FROM characters c JOIN players p USING (player_id) WHERE c.role = 'MAIN'",
    );
    expect(mains.length).toBe(16);
    for (const m of mains) expect([m['status'], Number(m['mine'])]).toEqual(['ACTIVE', 1]);
    // AI depth charts: every active player on them, nobody else.
    const [stale] = await db.query(
      `SELECT COUNT(*) AS n FROM depth_charts d JOIN players p USING (player_id)
        WHERE d.team_id <> (SELECT user_team_id FROM save_meta) AND (p.status <> 'ACTIVE' OR p.team_id <> d.team_id)`,
    );
    expect(Number(stale!['n'])).toBe(0);
    const [missing] = await db.query(
      `SELECT COUNT(*) AS n FROM players p WHERE p.team_id = ? AND p.position = 'WR' AND p.status = 'ACTIVE'
         AND NOT EXISTS (SELECT 1 FROM depth_charts d WHERE d.player_id = p.player_id)`,
      [aid],
    );
    expect(Number(missing!['n'])).toBe(0);
    // P1: an AI club without its QBs signs one back (or promotes one).
    await db.execBatch([
      { sql: "UPDATE contracts SET status = 'RELEASED' WHERE status = 'ACTIVE' AND player_id IN (SELECT player_id FROM players WHERE team_id = ? AND position = 'QB')", params: [aid] },
      { sql: "UPDATE players SET status = 'FA', team_id = NULL WHERE team_id = ? AND position = 'QB'", params: [aid] },
    ]);
    await run({ kind: 'advanceTurn' });
    const [qb] = await db.query("SELECT COUNT(*) AS n FROM players WHERE team_id = ? AND position = 'QB' AND status = 'ACTIVE'", [aid]);
    expect(Number(qb!['n'])).toBeGreaterThanOrEqual(2);
  });
});

describe('the money (T4-10)', () => {
  it('facilities ordered and finished, the scouting budget, the loan, the crisis, the AI’s investment', { timeout: 300_000 }, async () => {
    const { db, run } = await newGame();
    const f0 = (await run({ kind: 'finance' })).data;
    expect(f0).toMatchObject({ cash: 50, loan: 0, crisis: false, budget: { value: 4 } });
    expect(f0.facilities.map((x) => x.level)).toEqual([2, 2, 2, 3, 2]);
    // An order: paid at once, done after its weeks.
    const med = f0.facilities.find((x) => x.kind === 'MEDICAL')!;
    const f1 = (await run({ kind: 'upgradeFacility', facility: 'MEDICAL' })).data;
    expect(f1.cash).toBeCloseTo(50 - med.next!.cost, 2);
    expect(f1.facilities.find((x) => x.kind === 'MEDICAL')).toMatchObject({ level: 2, upgrading: { to: 3, turnsLeft: med.next!.weeks } });
    expect(f1.season.rows.find((r) => r.category === 'CONSTRUCTION')!.amount).toBeCloseTo(-med.next!.cost, 2);
    await expect(run({ kind: 'upgradeFacility', facility: 'MEDICAL' })).rejects.toThrow();
    expect((await run({ kind: 'setScoutingBudget', budget: 100 })).data.budget.value).toBe(8);
    // A turn books the year's fixed costs; the work finishes on time.
    await db.execBatch([{ sql: 'UPDATE facilities SET complete_turn_index = (SELECT turn_index + 1 FROM save_meta) WHERE upgrading_to IS NOT NULL' }]);
    await run({ kind: 'advanceTurn' }); // O7
    const f2 = (await run({ kind: 'finance' })).data;
    expect(f2.facilities.find((x) => x.kind === 'MEDICAL')).toMatchObject({ level: 3 });
    expect(f2.season.rows.find((r) => r.category === 'SCOUTING')!.amount).toBeCloseTo(-8 / 31, 1);
    expect(f2.cash).toBeLessThan(f1.cash);
    // Short of cash: the loan; beyond its limit, the crisis.
    await db.execBatch([{ sql: 'UPDATE teams SET cash_m = -30 WHERE is_user = 1' }]);
    await run({ kind: 'advanceTurn' }); // O8
    const f3 = (await run({ kind: 'finance' })).data;
    expect(f3.cash).toBe(0);
    expect(f3.loan).toBeGreaterThan(30);
    await db.execBatch([
      { sql: 'UPDATE teams SET cash_m = -20 WHERE is_user = 1' },
      { sql: 'UPDATE loans SET balance_m = 50 WHERE team_id = (SELECT team_id FROM teams WHERE is_user = 1)' },
    ]);
    expect((await run({ kind: 'finance' })).data.crisis).toBe(true);
    await expect(run({ kind: 'upgradeFacility', facility: 'TRAINING' })).rejects.toThrow('crisis');
    const gone = (await run({ kind: 'contracts' })).data.players.find((p) => p.salary < 2)!;
    await run({ kind: 'releasePlayer', player: gone.id });
    await expect(run({ kind: 'faOffer', player: gone.id, offer: { salary: 5, years: 1, guarantee: 50 } })).rejects.toThrow('crisis');
    // The AI builds at O1 when it has the cash.
    await db.execBatch([
      { sql: 'INSERT INTO seasons (season_id, league_id, year, salary_cap_m, cap_floor_m) SELECT 2, league_id, year + 1, salary_cap_m, cap_floor_m FROM seasons WHERE season_id = 1' },
      { sql: "UPDATE save_meta SET current_season_id = 2, turn_code = 'O1', turn_index = 31" },
      { sql: 'UPDATE teams SET cash_m = 200 WHERE is_user = 0' },
    ]);
    await run({ kind: 'advanceTurn' });
    const [built] = await db.query("SELECT COUNT(DISTINCT team_id) AS n FROM finance_ledger WHERE category = 'CONSTRUCTION' AND season_id = 2");
    expect(Number(built!['n'])).toBe(31);
    // The user's club, still in the crisis at O1: the owner's injection (T4-17) and its news.
    const [owner] = await db.query("SELECT SUM(amount_m) AS m FROM finance_ledger l JOIN teams t USING (team_id) WHERE t.is_user = 1 AND l.category = 'OWNER'");
    expect(Number(owner!['m'])).toBeGreaterThan(20);
    const f4 = (await run({ kind: 'finance' })).data;
    expect(f4.crisis).toBe(false);
    expect(f4.loan).toBeLessThan(50);
    const news = (await run({ kind: 'dashboard' })).data.news.find((n) => n.kind === 'BAILOUT');
    expect(news).toMatchObject({ kind: 'BAILOUT', turnCode: 'O1', user: true });
  });
});

describe('the staff (T4-11)', () => {
  it('the league’s staff, hiring and firing, the scouts, a retired player in the market, contracts at O2', { timeout: 300_000 }, async () => {
    const { db, run } = await newGame();
    const s0 = (await run({ kind: 'staff' })).data;
    expect(s0.staff.map((s) => s.role).sort()).toEqual(['DC', 'HC', 'OC', 'SCOUT', 'SCOUT']);
    expect(s0.market.length).toBeGreaterThanOrEqual(24);
    const [per] = await db.query("SELECT COUNT(*) AS n FROM staff WHERE status = 'EMPLOYED'");
    expect(Number(per!['n'])).toBe(32 * 5);
    // The scouting screen shows the club's scouts.
    const sc = (await run({ kind: 'scouting' })).data;
    expect(sc.scouts).toHaveLength(2);
    expect(sc.scouts[0]!.name).toBe(s0.staff.find((s) => s.role === 'SCOUT')!.name);
    // Fire the HC: a vacancy and the severance; hire one from the market; the role is then full.
    const hc = s0.staff.find((s) => s.role === 'HC')!;
    const s1 = (await run({ kind: 'fireStaff', staff: hc.id })).data;
    expect(s1.roles.HC.n).toBe(0);
    const [sev] = await db.query("SELECT SUM(amount_m) AS m FROM finance_ledger WHERE memo = ?", [`SEVERANCE:${hc.id}`]);
    expect(Number(sev!['m'])).toBeCloseTo(-hc.salary * hc.yearsLeft * 0.5, 2);
    const pick = s1.market.filter((s) => s.role === 'HC')[0]!;
    const s2 = (await run({ kind: 'hireStaff', staff: pick.id })).data;
    expect(s2.staff.find((s) => s.role === 'HC')!.id).toBe(pick.id);
    await expect(run({ kind: 'hireStaff', staff: s2.market.find((s) => s.role === 'HC')!.id })).rejects.toThrow();
    // A turn books the staff's salaries.
    await run({ kind: 'advanceTurn' }); // O7
    const s3 = (await run({ kind: 'staff' })).data;
    const pay = s3.staff.reduce((t, s) => t + s.salary, 0) + 13;
    const [st] = await db.query(
      "SELECT SUM(l.amount_m) AS m FROM finance_ledger l JOIN teams t USING (team_id) WHERE t.is_user = 1 AND l.category = 'STAFF' AND l.memo IS NULL",
    );
    expect(Number(st!['m'])).toBeCloseTo(-pay / 31, 2);
    // O1 of the next year: a retired player with a sharp mind joins the market as a coach (D-06).
    const [vet] = await db.query(
      "SELECT p.player_id FROM players p JOIN player_attributes a USING (player_id) WHERE p.status = 'ACTIVE' AND p.position = 'QB' ORDER BY a.AWR DESC LIMIT 1",
    );
    const vid = Number(vet!['player_id']);
    await db.execBatch([{ sql: 'UPDATE player_attributes SET AWR = 90, PRC = 90 WHERE player_id = ?', params: [vid] }]);
    const t0 = await turnState(db);
    const out = await staffStatements(db, { ...t0, turnCode: 'O1' }, [{ playerId: vid, position: 'QB', awr: 90, prc: 90, personality: 'FIERY' }]);
    await db.execBatch([...out.statements]);
    const [coach] = await db.query("SELECT role, status, teachable_json FROM staff WHERE former_player_id = ?", [vid]);
    expect(coach).toMatchObject({ role: 'OC', status: 'AVAILABLE' });
    // O2: the user's coach whose contract ended leaves; the AI keeps its roles filled.
    const mine = s3.staff.find((s) => s.role === 'OC')!;
    await db.execBatch([
      { sql: 'INSERT INTO seasons (season_id, league_id, year, salary_cap_m, cap_floor_m) SELECT 2, league_id, year + 1, salary_cap_m, cap_floor_m FROM seasons WHERE season_id = 1' },
      { sql: "UPDATE save_meta SET current_season_id = 2, turn_code = 'O2', turn_index = 32" },
      { sql: 'UPDATE staff SET contract_years = 1 WHERE status = ? AND (staff_id = ? OR staff_id % 3 = 0)', params: ['EMPLOYED', mine.id] },
    ]);
    const adv = (await run({ kind: 'advanceTurn' })).data;
    expect(adv.staffLeft).toContain(mine.name);
    const [short] = await db.query(
      `SELECT COUNT(*) AS n FROM teams t WHERE t.is_user = 0 AND (SELECT COUNT(*) FROM staff s WHERE s.team_id = t.team_id
         AND s.status = 'EMPLOYED' AND s.role IN ('HC', 'OC', 'DC')) < 3`,
    );
    expect(Number(short!['n'])).toBe(0);
  });
});

describe('abilities after creation (T4-12)', () => {
  it('epiphany in a played week; at O1 loss in decline and the awakening of a historic season', { timeout: 300_000 }, async () => {
    const { db, run } = await newGame();
    const g = content().abilityGrowth as unknown as {
      epiphany: { rarities: { UNCOMMON: { chance: number; minLevel: number } } };
      awakening: { chance: number };
      thermostat: { LEGENDARY: { high: number } };
    };
    const saved = { e: g.epiphany.rarities.UNCOMMON.chance, m: g.epiphany.rarities.UNCOMMON.minLevel, a: g.awakening.chance, h: g.thermostat.LEGENDARY.high };
    try {
      g.epiphany.rarities.UNCOMMON.chance = 1;
      // The expansion club's starters (T6-01) are under the usual level.
      g.epiphany.rarities.UNCOMMON.minLevel = 0;
      g.awakening.chance = 1;
      // The generated league is over the Legendary band: no thermostat on the awakening (T7-01).
      g.thermostat.LEGENDARY.high = 1;
      // The roster shows each player's candidates.
      const roster = (await run({ kind: 'roster' })).data;
      expect(roster.players.some((p) => p.growth.candidates.length > 0)).toBe(true);
      // Play until a turn with games: starters at the level learn an ability.
      let adv = (await run({ kind: 'advanceTurn', auto: true })).data;
      for (let i = 0; i < 6 && adv.played === 0; i++) adv = (await run({ kind: 'advanceTurn', auto: true })).data;
      const [n] = await db.query("SELECT COUNT(*) AS n FROM player_abilities WHERE acquired_via = 'INSPIRATION'");
      expect(Number(n!['n'])).toBeGreaterThan(0);
      expect(adv.abilities?.some((x) => x.kind === 'EPIPHANY')).toBe(true);
      // O1 of the next year: a slow veteran WR loses 光速; an MVP QB with 精密機械 awakens.
      const user = "(SELECT team_id FROM teams WHERE is_user = 1)";
      const [wr] = await db.query(`SELECT player_id FROM players WHERE team_id = ${user} AND position = 'WR' AND status = 'ACTIVE' ORDER BY player_id LIMIT 1`);
      const [qb] = await db.query(`SELECT player_id FROM players WHERE team_id = ${user} AND position = 'QB' AND status = 'ACTIVE' ORDER BY player_id LIMIT 1`);
      const w = Number(wr!['player_id']);
      const q = Number(qb!['player_id']);
      const [yr] = await db.query('SELECT year FROM seasons WHERE season_id = 1');
      const year = Number(yr!['year']) + 1;
      await db.execBatch([
        { sql: 'INSERT INTO seasons (season_id, league_id, year, salary_cap_m, cap_floor_m) SELECT 2, league_id, year + 1, salary_cap_m, cap_floor_m FROM seasons WHERE season_id = 1' },
        { sql: "UPDATE save_meta SET current_season_id = 2, turn_code = 'O1', turn_index = 31" },
        { sql: 'DELETE FROM player_abilities WHERE player_id IN (?, ?)', params: [w, q] },
        { sql: "INSERT INTO player_abilities (player_id, ability_id, slot, acquired_season_id, acquired_via) VALUES (?, 'WR_BURNER', 1, 1, 'INITIAL')", params: [w] },
        { sql: "INSERT INTO player_abilities (player_id, ability_id, slot, acquired_season_id, acquired_via) VALUES (?, 'QB_SURGEON', 1, 1, 'INITIAL')", params: [q] },
        { sql: 'UPDATE players SET birth_year = ? WHERE player_id = ?', params: [year - 31, w] },
        { sql: 'UPDATE players SET birth_year = ? WHERE player_id = ?', params: [year - 27, q] },
        { sql: 'UPDATE player_attributes SET SPD = 50 WHERE player_id = ?', params: [w] },
        { sql: 'UPDATE player_attributes SET AWR = 95, RDP = 95, DEC = 95 WHERE player_id = ?', params: [q] },
        { sql: `INSERT INTO awards (season_id, type, rank, player_id) VALUES (1, 'MVP', 1, ?)`, params: [q] },
      ]);
      const o1 = (await run({ kind: 'advanceTurn' })).data;
      const has = async (p: number, id: string) =>
        (await db.query('SELECT 1 FROM player_abilities WHERE player_id = ? AND ability_id = ?', [p, id])).length > 0;
      expect(await has(q, 'QB_MAESTRO')).toBe(true);
      expect(await has(q, 'QB_SURGEON')).toBe(false);
      expect(o1.abilities?.find((x) => x.kind === 'AWAKENING')).toMatchObject({ ability: '盤上の支配者', from: '精密機械' });
      const [status] = await db.query('SELECT status FROM players WHERE player_id = ?', [w]);
      expect(status!['status']).toBe('ACTIVE');
      {
        expect(await has(w, 'WR_BURNER')).toBe(false);
        expect(o1.abilities?.some((x) => x.kind === 'LOSS' && x.ability === '光速')).toBe(true);
      }
    } finally {
      g.epiphany.rarities.UNCOMMON.chance = saved.e;
      g.epiphany.rarities.UNCOMMON.minLevel = saved.m;
      g.awakening.chance = saved.a;
      g.thermostat.LEGENDARY.high = saved.h;
    }
  });
});

describe('the roster minimum (docs/02 §9.1)', () => {
  it('a user club without a center and a punter is filled from P1 and its games are played', { timeout: 300_000 }, async () => {
    const { db, run } = await newGame();
    const user = '(SELECT team_id FROM teams WHERE is_user = 1)';
    const gone = (await db.query(`SELECT player_id FROM players WHERE team_id = ${user} AND position IN ('C', 'P') AND status IN ('ACTIVE', 'PRACTICE')`)).map((r) => Number(r['player_id']));
    expect(gone.length).toBeGreaterThan(1);
    for (const id of gone)
      await db.execBatch([
        { sql: "UPDATE players SET status = 'FA', team_id = NULL WHERE player_id = ?", params: [id] },
        { sql: "UPDATE contracts SET status = 'RELEASED' WHERE player_id = ? AND status = 'ACTIVE'", params: [id] },
        { sql: 'DELETE FROM depth_charts WHERE player_id = ?', params: [id] },
      ]);
    const count = async (pos: string) =>
      Number((await db.query(`SELECT COUNT(*) AS n FROM players WHERE team_id = ${user} AND status = 'ACTIVE' AND position = ?`, [pos]))[0]!['n']);
    // The off-season is the user's to manage.
    await run({ kind: 'advanceTurn' }); // O7 → O8
    expect(await count('P')).toBe(0);
    await run({ kind: 'advanceTurn' }); // O8 → P1
    let adv = (await run({ kind: 'advanceTurn', auto: true })).data; // P1: the minimum is filled
    expect(await count('P')).toBe(1);
    expect(adv.emergencySigned?.length).toBeGreaterThan(0);
    // Games are played with the filled roster (no "nobody available").
    for (let i = 0; i < 4 && adv.played === 0; i++) adv = (await run({ kind: 'advanceTurn', auto: true })).data;
    expect(adv.played).toBeGreaterThan(0);
  });
});

describe('the league and its history (T4-13)', () => {
  it('a generated decade, the league screen, another club as the league sees it; a season joins the history', { timeout: 600_000 }, async () => {
    const { db, run } = await newGame();
    const h0 = (await run({ kind: 'history' })).data;
    expect(h0.almanac).toHaveLength(10);
    expect(h0.almanac.every((y) => y.generated && y.champion && y.awards.some((a) => a.type === 'MVP'))).toBe(true);
    // The expansion club (T6-01) has no past seasons; the other clubs have the decade.
    expect(h0.seasons).toHaveLength(0);
    const old = (await run({ kind: 'history', team: h0.clubs.find((c) => c.abbr !== h0.club.abbr)!.abbr })).data;
    expect(old.seasons).toHaveLength(10);
    expect(old.seasons.every((s) => s.wins + s.losses + s.ties === 17)).toBe(true);
    expect(h0.records.some((r) => r.scope === 'SEASON' && r.stat === 'pass_yds')).toBe(true);
    expect(h0.hallOfFame.length).toBeGreaterThan(0);
    // Asking again does not generate twice.
    expect((await run({ kind: 'history' })).data.almanac).toHaveLength(10);
    const other = h0.clubs.find((c) => c.abbr !== h0.club.abbr)!;
    expect((await run({ kind: 'history', team: other.abbr })).data.club.abbr).toBe(other.abbr);

    const lg = (await run({ kind: 'league' })).data;
    expect(lg.standings).toHaveLength(32);
    expect(lg.standings.filter((r) => r.user)).toHaveLength(1);
    const cp = (await run({ kind: 'clubPlayers', team: other.abbr })).data;
    expect(cp.players.length).toBeGreaterThan(40);
    const truth = new Map((await db.query(`SELECT p.player_id, a.ovr FROM players p JOIN player_attributes a USING (player_id)`)).map((r) => [Number(r['player_id']), Number(r['ovr'])]));
    for (const p of cp.players) {
      expect(p.ovrHigh - p.ovrLow).toBe(8);
      expect(truth.get(p.id)!).toBeGreaterThanOrEqual(p.ovrLow);
      expect(truth.get(p.id)!).toBeLessThanOrEqual(p.ovrHigh);
    }

    // A whole season: it joins the history with its champion and awards; leaders and records move.
    let adv;
    do adv = (await run({ kind: 'advanceTurn', auto: true })).data;
    while (adv.to !== 'O1');
    const lg2 = (await run({ kind: 'league' })).data;
    void lg2;
    const h1 = (await run({ kind: 'history' })).data;
    expect(h1.almanac).toHaveLength(11);
    const last = h1.almanac[0]!;
    expect(last).toMatchObject({ year: 2027, generated: false });
    expect(last.champion).toBeDefined();
    expect(last.awards.some((a) => a.type === 'MVP')).toBe(true);
    expect(h1.seasons.at(-1)).toMatchObject({ year: 2027, generated: false });
    expect(h1.seasons.at(-1)!.wins + h1.seasons.at(-1)!.losses + h1.seasons.at(-1)!.ties).toBe(17);
  });
});

describe('the expansion start (T6-01)', () => {
  it('the departed club, the main characters and the rivals, the news; the club can be renamed', { timeout: 120_000 }, async () => {
    const { db, run } = await newGame();
    const [former] = await db.query('SELECT abbr, left_year FROM former_teams');
    expect(former).toMatchObject({ abbr: content().expansion.departed.id });
    const chars = await db.query(
      `SELECT c.content_key FROM characters c JOIN players p USING (player_id) JOIN save_meta m ON p.team_id = m.user_team_id WHERE c.role = 'MAIN'`,
    );
    expect(chars).toHaveLength(content().characters.filter((ch) => ch.role === 'MAIN').length);
    // T6-08: the seven rivals, each on her club under her own name.
    const rivals = await db.query(
      `SELECT c.content_key, t.abbr, p.first_name, p.last_name FROM characters c JOIN players p USING (player_id) JOIN teams t ON t.team_id = p.team_id WHERE c.role = 'RIVAL' ORDER BY c.content_key`,
    );
    const defs = content().characters.filter((ch) => ch.role === 'RIVAL').sort((a, b) => (a.id < b.id ? -1 : 1));
    expect(rivals.map((r) => [r['content_key'], r['abbr'], `${String(r['first_name'])} ${String(r['last_name'])}`])).toEqual(
      defs.map((ch) => [ch.id, ch.team, `${ch.firstName} ${ch.lastName}`]),
    );
    const d = (await run({ kind: 'dashboard' })).data;
    expect(d.news.some((n) => n.kind === 'EXPANSION')).toBe(true);
    // The Paris club joins as the league's first in Europe (ADR-020, T14-08); an old Las Vegas save would not.
    expect(d.news.find((n) => n.kind === 'EXPANSION')).toMatchObject({ firstInEurope: true, departed: 'Baltimore Lamplighters' });
    const renamed = (await run({ kind: 'renameClub', nickname: 'Lumières' })).data;
    expect(renamed.user.name).toMatch(/Lumières$/);
    await expect(run({ kind: 'renameClub', nickname: '!!' })).rejects.toThrow('INVALID_NICKNAME');
  });
});
