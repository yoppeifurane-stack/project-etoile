/**
 * The players' week (T4-03, docs/08 §13.1 ④⑥ and O1's ②): growth by practice and snaps up to the
 * hidden caps, condition, season fatigue, morale and popularity; at O1 the year's decline, the
 * history and retirements. Statements only, written with the rest of the turn.
 * @see docs/02_gdd.md §6, docs/08_data_model.md §13.1
 */
import {
  abilityThermostat,
  ageIn,
  annualDecline,
  archetype,
  convertStep,
  declineStart,
  epiphanyCandidates,
  knackLevel,
  knackTarget,
  facilityEffect,
  initialCaps,
  potentialShift,
  initialProficiency,
  levelDrop,
  unitOf,
  nextCondition,
  nextFatigue,
  nextMorale,
  nextPopularity,
  ovr,
  retirementChance,
  rollEpiphany,
  seasonEndChanges,
  turnPhase,
  weeklyGrowth,
  type Award,
  type LeagueAbilityShares,
  frontGrowth,
  frontDecline as frontDeclineOf,
  rankOf as rankAt,
} from '@etoile/core';
import { ATTR_CODES, createRng, parseSeed, type AttrCode, type Attrs, type PlayerSnapshot, type Position } from '@etoile/engine';
import {
  activeInjuries,
  devStatements,
  growthStatements,
  gamesPlayed,
  historyStatement,
  loadDevRows,
  loadPracticePoints,
  playerIdOf,
  practicePointsStatement,
  retireStatements,
  seasonGames,
  seriouslyInjured,
  turnState,
  turnLines,
  type SqlExecutor,
  type SqlStatement,
  type TurnState,
} from '@etoile/persistence';
import type { TrainUnit } from '@etoile/content';
import { content, economy } from './content.ts';
import { facilityLevels } from './finance.ts';
import { gmProfiles } from './gm.ts';
import { userAbbr } from './contracts.ts';
import { growthFactors } from './staff.ts';
import { practiceOf, type PlayerPractice } from './practice.ts';
import { USES } from './learningUses.ts';
import { overcomeThisTurn, resolveTeaching } from './teaching.ts';
import { tailwindStatement, tailwindWeek } from './tailwind.ts';

/** A change of a player's abilities (T4-12, docs/04 §12). */
export interface AbilityEvent {
  readonly team: string;
  readonly playerId: number;
  readonly name: string;
  readonly kind: 'EPIPHANY' | 'PROMOTION' | 'AWAKENING' | 'LOSS' | 'TAUGHT' | 'TEACH_FAILED' | 'OVERCOME';
  /** The ability learned, promoted to, lost, taught or overcome. */
  readonly ability: string;
  /** For a promotion or awakening, the ability it replaced. */
  readonly from?: string;
}

/** An attribute that rose in the week's growth (T10-08). */
export interface AttrUp {
  /** The attribute (docs/04 §2). */
  readonly key: string;
  readonly from: number;
  readonly to: number;
  readonly fromRank: string;
  readonly toRank: string;
  /** A special training this week went into it (learning points). */
  readonly trained: boolean;
}

/** One of the user's players who rose this week (T10-08): the OVR and the attributes, the biggest rise first. */
export interface GrowthLine {
  readonly playerId: number;
  readonly name: string;
  readonly position: string;
  readonly ovrFrom: number;
  readonly ovrTo: number;
  readonly ups: readonly AttrUp[];
}

export interface DevelopmentOut {
  readonly statements: SqlStatement[];
  /** The user's players who rose this week (T10-08). */
  readonly growth: readonly GrowthLine[];
  /** Abilities learned, promoted, awakened or lost this turn (T4-12). */
  readonly abilities: readonly AbilityEvent[];
  /** Players who retired this turn (O1), by club. */
  readonly retired: readonly {
    readonly team: string;
    readonly name: string;
    readonly age: number;
    /** For the staff (T4-11): who she was. */
    readonly playerId: number;
    readonly position: string;
    readonly awr: number;
    readonly prc: number;
    readonly personality: string;
  }[];
}

/** @see docs/02 §6 */
/** The practice's experience × the training facility (docs/02 §8.5, T4-10). */
function trained(exp: number | Readonly<Record<AttrCode, number>>, k: number): number | Record<AttrCode, number> {
  if (typeof exp === 'number') return exp * k;
  return Object.fromEntries(ATTR_CODES.map((a) => [a, exp[a] * k])) as Record<AttrCode, number>;
}

export async function developmentWeek(
  db: SqlExecutor,
  st: TurnState,
  master: bigint,
  awards: readonly Award[],
): Promise<DevelopmentOut> {
  const c = content();
  const dev = c.development;
  const phase = turnPhase(st.turnCode);
  const o1 = st.turnCode === 'O1';
  // The practice squad (D-17) grows and practices too.
  const rows = [...(await loadDevRows(db)), ...(await loadDevRows(db, 'PRACTICE'))].sort((a, b) => a.playerId - b.playerId);
  const practicing = phase !== 'OFFSEASON';
  const practice = practicing ? await practiceOf(db, rows) : new Map<number, PlayerPractice>();
  const fits = new Map<string, number>();
  if (practicing)
    for (const r of await db.query(
      // Only the players who practise (the rows above; T7-02: not the whole table).
      `SELECT f.player_id, f.position, f.proficiency FROM player_position_fit f JOIN players p USING (player_id)
        WHERE p.status IN ('ACTIVE', 'PRACTICE') ORDER BY f.player_id`,
    ))
      fits.set(`${Number(r['player_id'])}|${String(r['position'])}`, Number(r['proficiency']));
  const lines = await turnLines(db, st.seasonId, st.turnCode);
  const hurt = await activeInjuries(db);
  // The AI clubs' front office (D-21, T6-02): its conditioning slows or hastens the decline. (The
  // practice's facility, coaches and front office are in `applyPractice`, T12-05.)
  const user = await userAbbr(db);
  const eco = economy();
  const aiProfiles = [...(await gmProfiles(db, st))].filter(([t]) => t !== user);
  const frontDecline = new Map(aiProfiles.map(([t, pr]) => [t, frontDeclineOf(pr, eco)]));
  const serious = o1 ? await seriouslyInjured(db, st.seasonId - 1, dev.retirement.seriousWeeks) : new Set<number>();
  const games = (await seasonGames(db, st.seasonId)).filter(
    (g) => g.turnCode === st.turnCode && g.status === 'FINAL',
  );
  const result = new Map<string, { r: 'W' | 'L' | 'T'; playoff: boolean }>();
  for (const g of games) {
    const h = g.homeScore ?? 0;
    const a = g.awayScore ?? 0;
    const playoff = g.kind === 'PLAYOFF';
    result.set(g.home, { r: h > a ? 'W' : h < a ? 'L' : 'T', playoff });
    result.set(g.away, { r: a > h ? 'W' : a < h ? 'L' : 'T', playoff });
  }
  // The most snaps of the team in a unit (the team's plays, as near as the stats tell).
  const teamMax = new Map<string, { off: number; def: number }>();
  const teamOf = new Map(rows.map((r) => [r.playerId, r.team]));
  for (const [pid, l] of lines) {
    const t = teamOf.get(pid);
    if (!t) continue;
    const m = teamMax.get(t) ?? { off: 0, def: 0 };
    teamMax.set(t, { off: Math.max(m.off, l.snapsOff), def: Math.max(m.def, l.snapsDef) });
  }
  const starters = new Set(
    (
      await db.query(
        `SELECT DISTINCT d.player_id FROM depth_charts d WHERE d.depth = (
           SELECT MIN(x.depth) FROM depth_charts x WHERE x.team_id = d.team_id AND x.slot = d.slot)
         ORDER BY d.player_id`,
      )
    ).map((r) => Number(r['player_id'])),
  );
  const award = new Map<number, { week: boolean; season: number }>();
  for (const a of awards) {
    if (!a.player) continue;
    const id = playerIdOf(a.player);
    const x = award.get(id) ?? { week: false, season: 0 };
    award.set(id, a.week !== undefined ? { ...x, week: true } : { ...x, season: x.season + 1 });
  }

  // Abilities (T4-12): what each holds, by slot; at O1 last season's games and awards.
  const held = new Map<number, { id: string; slot: number }[]>();
  for (const r of await db.query(
    `SELECT b.player_id, b.ability_id, b.slot FROM player_abilities b JOIN players p USING (player_id)
      WHERE p.status <> 'RETIRED' ORDER BY b.player_id, b.slot`,
  ))
    held.set(Number(r['player_id']), [...(held.get(Number(r['player_id'])) ?? []), { id: String(r['ability_id']), slot: Number(r['slot']) }]);
  const lastGames = o1 ? await gamesPlayed(db, st.seasonId - 1) : new Map<string, number>();
  const lastAwards = new Map<number, string[]>();
  if (o1)
    for (const r of await db.query(
      'SELECT player_id, type FROM awards WHERE season_id = ? AND player_id IS NOT NULL AND week_no IS NULL ORDER BY award_id',
      [st.seasonId - 1],
    ))
      lastAwards.set(Number(r['player_id']), [...(lastAwards.get(Number(r['player_id'])) ?? []), String(r['type'])]);
  const abilityEvents: AbilityEvent[] = [];
  const statements: SqlStatement[] = [];
  // Coach teaching ending this turn, and the overcoming bought this week (T5-09, learning points).
  const teaching = await resolveTeaching(db, st, master, held);
  statements.push(...teaching.statements);
  abilityEvents.push(...teaching.events);
  const overcome = await overcomeThisTurn(db, st);
  const overcomeRng = createRng(master, `overcome-${st.turnIndex}`);
  const overcomeChance = USES.actions['OVERCOME']?.chance ?? 0;
  const abilityRng = createRng(master, `abilities-${st.turnIndex}`);
  // Knacks (docs/02 §11.10, T6-11): by player and ability; the AI clubs' on their own stream.
  // Levels for the epiphany chance, points for the AI's weekly knack (T7-01).
  const knacks = new Map<number, Map<string, number>>();
  const knackPoints = new Map<number, Map<string, number>>();
  for (const r of await db.query('SELECT player_id, ability_id, level, points FROM player_knacks ORDER BY player_id, ability_id')) {
    const m = knacks.get(Number(r['player_id'])) ?? new Map<string, number>();
    m.set(String(r['ability_id']), Number(r['level']));
    knacks.set(Number(r['player_id']), m);
    const pts = knackPoints.get(Number(r['player_id'])) ?? new Map<string, number>();
    pts.set(String(r['ability_id']), Number(r['points']));
    knackPoints.set(Number(r['player_id']), pts);
  }
  const knackRng = createRng(master, `knacks-${st.turnIndex}`);
  // The epiphany thermostat (docs/05 §7.2): positives a starter in the league against the target.
  const epiphanyScale = practicing ? abilityThermostat(await leagueAbilityShares(db), c.abilityGrowth).epiphanyScale : 1;

  // The week's growth of the user's players (T10-08): the special trainings bought this turn, by player.
  const growth: GrowthLine[] = [];
  const trainedMenus = new Map<number, Set<string>>();
  if (practicing)
    for (const r of await db.query(`SELECT target_json FROM learning_spends WHERE action = 'SPECIAL_TRAINING' AND season_id = ? AND turn_index = ? ORDER BY spend_id`, [st.seasonId, st.turnIndex])) {
      const x = JSON.parse(String(r['target_json'])) as { playerId?: number; menu?: string };
      if (typeof x.playerId === 'number' && x.menu) trainedMenus.set(x.playerId, new Set([...(trainedMenus.get(x.playerId) ?? []), ...(dev.practice.menus[x.menu as keyof typeof dev.practice.menus] ?? [])]));
    }
  const week = await practiceWeek(db, st);
  const rng = createRng(master, `development-${st.turnIndex}`);
  const retired: DevelopmentOut['retired'][number][] = [];
  // The free agents nobody signed retire more readily (docs/02 §6.7, T4-14).
  if (o1) {
    const faRng = createRng(master, `retire-fa-${st.turnIndex}`);
    for (const p of await loadDevRows(db, 'FA')) {
      const chance = retirementChance(
        { age: ageIn(p.birthYear, st.year), ovr: p.ovr, seriousInjury: false, personality: p.personality, freeAgent: true },
        dev,
      );
      if (faRng.chance(chance)) statements.push(...retireStatements(p.playerId, st.seasonId));
    }
  }
  let peakShift: number | undefined;
  // The ability thermostat on the promotions to Elite and Legendary (docs/05 §7.2, T7-01).
  const promotionScale = o1 ? abilityThermostat(await leagueAbilityShares(db), c.abilityGrowth).rarityScale : undefined;
  for (const p of rows) {
    const age = ageIn(p.birthYear, st.year);
    const snap = (attrs: Attrs): PlayerSnapshot => ({
      id: `P${p.playerId}`,
      position: p.position,
      attrs,
      condition: p.condition,
      fit: { [p.position]: 100 },
      abilities: [],
    });
    // New players' caps: the talent thermostat's potential shift (docs/05 §7.1, T7-01).
    peakShift ??= p.caps ? undefined : potentialShift(await startersMean(db), c.draft);
    const caps =
      p.caps ?? initialCaps(p.attrs, p.ovr, p.potential, dev, createRng(master, `caps-${p.playerId}`), peakShift ?? 0);
    let attrs = p.attrs;
    let exp = p.exp;
    const line = lines.get(p.playerId);
    const injured = hurt.has(`P${p.playerId}`);
    const grows = practicing && !injured;
    const pr = practice.get(p.playerId);
    if (grows) {
      // The week's practice went in on its practice days and before the games (T12-05,
      // `applyPractice`); here only the playing time's experience.
      const g = weeklyGrowth({ age, growthType: p.growthType, potential: p.potential, attrs, caps, exp }, line?.snaps ?? 0, dev, 0);
      attrs = g.attrs;
      exp = g.exp;
    }
    // 「今週の成長」: from the week's start (before its first practice day) to now.
    if (practicing && p.team === user) {
      const from = week.start[String(p.playerId)] ?? p.attrs;
      const x = growthLine(p, from, attrs, trainedMenus.get(p.playerId));
      if (x) growth.push(x);
    }
    if (o1) {
      const before = attrs;
      const declined = annualDecline({ age, position: p.position, growthType: p.growthType, attrs }, dev, rng);
      // The front office's conditioning (D-21, T6-02): a good one slows the decline, a poor one hastens it.
      const keep = frontDecline.get(p.team) ?? 1;
      attrs = keep === 1 ? declined : (Object.fromEntries(ATTR_CODES.map((a) => [a, Math.round(before[a] - (before[a] - declined[a]) * keep)])) as typeof attrs);
      statements.push(historyStatement(p.playerId, st.seasonId, 'O1', attrs, ovr(snap(attrs), c.ratings)));
      const chance = retirementChance(
        { age, ovr: ovr(snap(attrs), c.ratings), seriousInjury: serious.has(p.playerId), personality: p.personality },
        dev,
      );
      if (rng.chance(chance)) {
        statements.push(...retireStatements(p.playerId, st.seasonId));
        retired.push({ team: p.team, name: p.name, age, playerId: p.playerId, position: p.position, awr: attrs.AWR, prc: attrs.PRC, personality: p.personality });
        continue;
      }
      // The season's end for her abilities: loss in decline, promotion, awakening (docs/04 §12).
      const mine = held.get(p.playerId) ?? [];
      const changes = seasonEndChanges(
        {
          position: p.position,
          age,
          attrs,
          abilities: mine.map((x) => x.id),
          inDecline: age >= declineStart(p.position, p.growthType, dev),
        },
        { games: lastGames.get(`P${p.playerId}`) ?? 0, awards: lastAwards.get(p.playerId) ?? [] },
        c.abilities,
        c.abilityGrowth,
        abilityRng,
        promotionScale,
      );
      for (const x of changes) {
        if (x.kind === 'LOSS')
          statements.push({ sql: 'DELETE FROM player_abilities WHERE player_id = ? AND ability_id = ?', params: [p.playerId, x.from] });
        else
          statements.push({
            sql: `UPDATE player_abilities SET ability_id = ?, acquired_season_id = ?, acquired_via = ?
                   WHERE player_id = ? AND ability_id = ?`,
            params: [x.to, st.seasonId, x.kind === 'PROMOTION' ? 'UPGRADE' : 'AWAKENING', p.playerId, x.from],
          });
        abilityEvents.push({
          team: p.team,
          playerId: p.playerId,
          name: p.name,
          kind: x.kind,
          ...(x.kind === 'LOSS' ? { ability: x.from } : { ability: x.to, from: x.from }),
        });
      }
    }
    const team = result.get(p.team);
    const max = teamMax.get(p.team);
    const share =
      line && max
        ? Math.max(max.off ? line.snapsOff / max.off : 0, max.def ? line.snapsDef / max.def : 0)
        : team
          ? 0
          : undefined;
    const fatigue = o1
      ? 0
      : Math.max(0, Math.min(100, nextFatigue(p.fatigue, line?.snaps ?? 0, dev) + (pr?.effect.fatigue ?? 0)));
    // Individual menus that change more than attributes (docs/02 §9.6, docs/04 §5.3).
    if (grows && pr?.menu.menu === 'CONVERT' && pr.menu.target && pr.menu.target !== p.position) {
      const to = pr.menu.target as Position;
      const now = fits.get(`${p.playerId}|${to}`) ?? initialProficiency(p.position, c.positions)[to];
      const initial = initialProficiency(p.position, c.positions)[to];
      statements.push({
        sql: `INSERT INTO player_position_fit (player_id, position, proficiency) VALUES (?, ?, ?)
                ON CONFLICT (player_id, position) DO UPDATE SET proficiency = excluded.proficiency`,
        params: [p.playerId, to, convertStep(now, Math.min(initial, now), c.positions)],
      });
    }
    // The week's epiphany (docs/04 §12 ②): level, playing time, practice, veterans.
    if (grows && share !== undefined && share > 0) {
      const mine = held.get(p.playerId) ?? [];
      const practiced = new Set<string>([
        // The week's unit trains its attributes for its own players (T12-04).
        ...(pr && pr.plan.unit !== 'REST' && unitOf(p.position, dev) === pr.plan.unit ? dev.practice.units[pr.plan.unit]!.attrs : []),
        ...((pr ? (dev.practice.menus as Readonly<Record<string, readonly string[]>>)[pr.menu.menu] : undefined) ?? []),
      ]);
      const mineKnacks = knacks.get(p.playerId);
      const candidates = epiphanyCandidates(
        { position: p.position, age, attrs, abilities: mine.map((x) => x.id) },
        { snapShare: share, practiced, scale: epiphanyScale, ...(mineKnacks ? { knacks: mineKnacks } : {}) },
        c.abilities,
        c.abilityGrowth,
      );
      const got = rollEpiphany(candidates, abilityRng);
      // An AI club's player picks up a knack as often as the user's do from the events (§11.10).
      if (!got && p.team !== user && share >= c.abilityGrowth.epiphany.minSnapShare && knackRng.chance(c.abilityGrowth.knack.aiPerWeek)) {
        const target = knackTarget(candidates, c.abilities);
        if (target) {
          const pts = Math.min(c.abilityGrowth.knack.maxLevel * c.abilityGrowth.knack.pointsPerLevel, (knackPoints.get(p.playerId)?.get(target) ?? 0) + 1);
          statements.push({
            sql: 'INSERT OR REPLACE INTO player_knacks (player_id, ability_id, points, level) VALUES (?, ?, ?, ?)',
            params: [p.playerId, target, pts, knackLevel(pts, c.abilityGrowth)],
          });
        }
      }
      if (got && mineKnacks?.has(got)) statements.push({ sql: 'DELETE FROM player_knacks WHERE player_id = ? AND ability_id = ?', params: [p.playerId, got] });
      if (got) {
        const used = new Set(mine.map((x) => x.slot));
        let slot = 1;
        while (used.has(slot)) slot++;
        statements.push({
          sql: `INSERT INTO player_abilities (player_id, ability_id, slot, acquired_season_id, acquired_via)
                VALUES (?, ?, ?, ?, 'INSPIRATION')`,
          params: [p.playerId, got, slot, st.seasonId],
        });
        abilityEvents.push({ team: p.team, playerId: p.playerId, name: p.name, kind: 'EPIPHANY', ability: got });
      }
    }
    // Overcoming a red ability: the practice menu's weekly roll, and one more roll for each
    // overcoming bought with learning points (docs/02 §9.6, §10.6).
    const reds = new Set<string>();
    if (grows && pr?.menu.menu === 'OVERCOME' && pr.menu.target && rng.chance(dev.practice.overcome)) reds.add(pr.menu.target);
    for (const id of overcome.get(p.playerId) ?? [])
      if ((held.get(p.playerId) ?? []).some((x) => x.id === id) && overcomeRng.chance(overcomeChance)) reds.add(id);
    for (const id of [...reds].sort()) {
      statements.push({ sql: 'DELETE FROM player_abilities WHERE player_id = ? AND ability_id = ?', params: [p.playerId, id] });
      if ((held.get(p.playerId) ?? []).some((x) => x.id === id))
        abilityEvents.push({ team: p.team, playerId: p.playerId, name: p.name, kind: 'OVERCOME', ability: id });
    }
    const morale = nextMorale(
      p.morale,
      {
        personality: p.personality,
        ...(team ? { result: team.r } : {}),
        starter: starters.has(p.playerId) && !injured,
        ...(share !== undefined ? { snapShare: share } : {}),
      },
      dev,
    );
    const a = award.get(p.playerId);
    const popularity = nextPopularity(
      p.popularity,
      {
        touchdowns: line?.touchdowns ?? 0,
        win: team?.r === 'W' && (line?.snaps ?? 0) > 0,
        playoffWin: team?.r === 'W' && team.playoff && (line?.snaps ?? 0) > 0,
        playerOfWeek: a?.week ?? false,
        seasonAwards: a?.season ?? 0,
      },
      dev,
    );
    const condition = nextCondition(p.condition, { morale, fatigue }, dev, rng);
    const s = snap(attrs);
    statements.push(
      ...devStatements(
        {
          playerId: p.playerId,
          attrs,
          ovr: ovr(s, c.ratings),
          archetype: archetype(s, c).id,
          caps,
          exp,
          condition,
          fatigue,
          morale,
          popularity,
        },
        st.turnIndex,
        { grew: grows || o1, newCaps: p.caps === undefined },
      ),
    );
  }
  // The week's unit (T12-04): chemistry of its pair kinds (docs/04 §11 「練習：同ユニットの練習で週 +2」)
  // and its practice points (the level, docs/02 §9.6).
  const teamPlans = new Map<string, { teamId: number; unit: string }>();
  for (const p of rows) {
    const x = practice.get(p.playerId);
    if (x && x.teamId !== undefined && !teamPlans.has(p.team)) teamPlans.set(p.team, { teamId: x.teamId, unit: x.plan.unit });
  }
  const points = practicing || o1 ? await loadPracticePoints(db) : new Map<number, Map<string, number>>();
  for (const [team, { teamId, unit }] of [...teamPlans].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (unit === 'REST') continue;
    const kinds = [...dev.practice.units[unit as TrainUnit]!.chemistry].sort();
    statements.push(practicePointsStatement(teamId, unit, (points.get(teamId)?.get(unit) ?? 0) + dev.practice.level.gain));
    if (kinds.length === 0) continue;
    statements.push({
      sql: `UPDATE chemistry SET value = MIN(100, value + ?), updated_turn_index = ?
             WHERE kind IN (${kinds.map(() => '?').join(', ')}) AND player_a_id IN (
               SELECT p.player_id FROM players p JOIN teams t USING (team_id) WHERE t.abbr = ?)`,
      params: [dev.practice.chemistryGain, st.turnIndex, ...kinds, team],
    });
  }
  // A new season (O1): every club's levels drop one (Lv1 keeps its points).
  if (o1)
    for (const [teamId, m] of [...points].sort(([a], [b]) => a - b))
      for (const [unit, pts] of [...m].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const after = levelDrop(pts, dev);
        if (after !== pts) statements.push(practicePointsStatement(teamId, unit, after));
      }
  return { statements, retired, abilities: abilityEvents, growth };
}

/** One of the user's players' rise from `from` to `to` (none when nothing rose). @see docs/06 §4.0 */
export function growthLine(
  p: { readonly playerId: number; readonly name: string; readonly position: Position },
  from: Attrs,
  to: Attrs,
  trainedAttrs?: ReadonlySet<string>,
): GrowthLine | undefined {
  const c = content();
  const snap = (attrs: Attrs): PlayerSnapshot => ({ id: `P${p.playerId}`, position: p.position, attrs, condition: 'NORMAL', fit: { [p.position]: 100 }, abilities: [] });
  const ups: AttrUp[] = [];
  for (const a of ATTR_CODES) {
    if (to[a] <= from[a]) continue;
    ups.push({ key: a, from: from[a], to: to[a], fromRank: rankAt(from[a], c.ratings), toRank: rankAt(to[a], c.ratings), trained: Boolean(trainedAttrs?.has(a)) });
  }
  if (!ups.length) return undefined;
  return {
    playerId: p.playerId,
    name: p.name,
    position: p.position,
    ovrFrom: ovr(snap(from), c.ratings),
    ovrTo: ovr(snap(to), c.ratings),
    // the biggest rise first; then a rank's change, then the attribute's order (docs/04 §2)
    ups: ups.sort((x, y) => y.to - y.from - (x.to - x.from) || Number(y.fromRank !== y.toRank) - Number(x.fromRank !== x.toRank)),
  };
}

/**
 * The week's practice so far (T12-05): the share of the week's practice experience already turned
 * into attributes (0–1), and the user's players' attributes at the week's start (for 「今週の成長」).
 * Kept in `game_settings` under `practice.week`; another turn's value counts as nothing yet.
 * @see docs/02_gdd.md §9.6
 */
export interface PracticeWeek {
  readonly seasonId: number;
  readonly turnIndex: number;
  readonly done: number;
  readonly start: Readonly<Record<string, Attrs>>;
}
const WEEK_KEY = 'practice.week';

export async function practiceWeek(db: SqlExecutor, st: TurnState): Promise<PracticeWeek> {
  const [r] = await db.query('SELECT value FROM game_settings WHERE key = ?', [WEEK_KEY]);
  const w = r ? (JSON.parse(String(r['value'])) as PracticeWeek) : undefined;
  return w && w.seasonId === st.seasonId && w.turnIndex === st.turnIndex ? w : { seasonId: st.seasonId, turnIndex: st.turnIndex, done: 0, start: {} };
}

function weekStatement(w: PracticeWeek): SqlStatement {
  return { sql: 'INSERT OR REPLACE INTO game_settings (key, value) VALUES (?, ?)', params: [WEEK_KEY, JSON.stringify(w)] };
}

/** The user's players' attributes at the week's start, taken before the week's first growth. */
export async function withWeekStart(db: SqlExecutor, st: TurnState, w: PracticeWeek): Promise<PracticeWeek> {
  if (Object.keys(w.start).length) return w;
  const user = await userAbbr(db);
  const start: Record<string, Attrs> = {};
  for (const p of [...(await loadDevRows(db)), ...(await loadDevRows(db, 'PRACTICE'))]) if (p.team === user) start[String(p.playerId)] = p.attrs;
  return { ...w, start };
}

/** The practice experience × of the club's facility, coaches and (AI) front office (docs/02 §8.5, §6.2, D-21). */
async function trainingFactor(db: SqlExecutor, st: TurnState): Promise<(team: string, position: Position) => number> {
  const c = content();
  const levels = await facilityLevels(db);
  const coaching = await growthFactors(db);
  const user = await userAbbr(db);
  const eco = economy();
  const front = new Map([...(await gmProfiles(db, st))].filter(([t]) => t !== user).map(([t, pr]) => [t, frontGrowth(pr, eco)]));
  return (team, position) =>
    facilityEffect('TRAINING', levels.get(team)?.TRAINING ?? 1, c.finance) * (coaching.get(team)?.(position) ?? 1) * (front.get(team) ?? 1);
}

/**
 * A share of the week's practice turned into attributes now (T12-05): on a practice day (its share
 * of the week) and, before the turn's games, what is left. Every club the same way, the same
 * conversion as the week's (the caps, the age); the injured do not practise. Returns the user's
 * players who rose with it.
 * @see docs/02_gdd.md §9.6, docs/adr/ADR-016-phase12-training-and-rewards.md
 */
export async function applyPractice(db: SqlExecutor, st: TurnState, master: bigint, share: number): Promise<GrowthLine[]> {
  if (turnPhase(st.turnCode) === 'OFFSEASON') return [];
  const c = content();
  const dev = c.development;
  let w = await practiceWeek(db, st);
  const s = Math.min(share, 1 - w.done);
  if (s <= 1e-9) return [];
  w = await withWeekStart(db, st, w);
  const rows = [...(await loadDevRows(db)), ...(await loadDevRows(db, 'PRACTICE'))].sort((a, b) => a.playerId - b.playerId);
  const practice = await practiceOf(db, rows);
  const hurt = await activeInjuries(db);
  const factor = await trainingFactor(db, st);
  const user = await userAbbr(db);
  // The learning's tailwind (T19-05): the user's club only, the week's percent on its practice experience.
  // The save's own club even under the autopilot (event-sim), which runs it like an AI club.
  const tw = await tailwindWeek(db, st);
  const lift = tw && tw.pct > 0 ? 1 + tw.pct / 100 : 1;
  const [own] = lift !== 1 ? await db.query('SELECT t.abbr FROM save_meta m JOIN teams t ON t.team_id = m.user_team_id') : [];
  const owner = own ? String(own['abbr']) : user;
  let tailUps = 0;
  const statements: SqlStatement[] = [];
  const lines: GrowthLine[] = [];
  let peakShift: number | undefined;
  for (const p of rows) {
    if (hurt.has(`P${p.playerId}`)) continue;
    peakShift ??= p.caps ? undefined : potentialShift(await startersMean(db), c.draft);
    const caps = p.caps ?? initialCaps(p.attrs, p.ovr, p.potential, dev, createRng(master, `caps-${p.playerId}`), peakShift ?? 0);
    const input = { age: ageIn(p.birthYear, st.year), growthType: p.growthType, potential: p.potential, attrs: p.attrs, caps, exp: p.exp };
    const exp = practice.get(p.playerId)?.effect.exp ?? 1;
    const mine = p.team === owner && lift !== 1;
    const g = weeklyGrowth(input, 0, dev, trained(exp, factor(p.team, p.position) * s * (mine ? lift : 1)));
    if (mine) {
      // What the tailwind added: the same growth without it, attribute by attribute.
      const plain = weeklyGrowth(input, 0, dev, trained(exp, factor(p.team, p.position) * s));
      for (const a of ATTR_CODES) tailUps += Math.max(0, g.attrs[a] - plain.attrs[a]);
    }
    const snap: PlayerSnapshot = { id: `P${p.playerId}`, position: p.position, attrs: g.attrs, condition: p.condition, fit: { [p.position]: 100 }, abilities: [] };
    statements.push(...growthStatements(p.playerId, g.attrs, ovr(snap, c.ratings), g.exp, st.turnIndex, p.caps ? undefined : caps));
    if (p.team === user) {
      const x = growthLine(p, p.attrs, g.attrs);
      if (x) lines.push(x);
    }
  }
  statements.push(weekStatement({ ...w, done: w.done + s }));
  if (tw && tailUps > 0) statements.push(tailwindStatement({ ...tw, ups: tw.ups + tailUps }));
  await db.execBatch(statements);
  return lines;
}

/**
 * A special training (learning points) on the spot (T12-05, ADR-016): the experience it gave turns
 * into attributes now, the same conversion as the week's (the caps). The week's start is kept
 * first, so 「今週の成長」 counts it. Returns her rise (none when nothing rose).
 * @see docs/02_gdd.md §10.6, docs/adr/ADR-016-phase12-training-and-rewards.md
 */
export async function convertNow(db: SqlExecutor, playerId: number, trainedAttrs: ReadonlySet<string>): Promise<GrowthLine | undefined> {
  const c = content();
  const dev = c.development;
  const st = await turnState(db);
  const w = await withWeekStart(db, st, await practiceWeek(db, st));
  const p = [...(await loadDevRows(db)), ...(await loadDevRows(db, 'PRACTICE'))].find((x) => x.playerId === playerId);
  if (!p) return undefined;
  const caps = p.caps ?? initialCaps(p.attrs, p.ovr, p.potential, dev, createRng(parseSeed(st.masterSeed), `caps-${p.playerId}`), potentialShift(await startersMean(db), c.draft));
  const g = weeklyGrowth({ age: ageIn(p.birthYear, st.year), growthType: p.growthType, potential: p.potential, attrs: p.attrs, caps, exp: p.exp }, 0, dev, 0);
  const snap: PlayerSnapshot = { id: `P${p.playerId}`, position: p.position, attrs: g.attrs, condition: p.condition, fit: { [p.position]: 100 }, abilities: [] };
  await db.execBatch([...growthStatements(p.playerId, g.attrs, ovr(snap, c.ratings), g.exp, st.turnIndex, p.caps ? undefined : caps), weekStatement(w)]);
  return growthLine(p, p.attrs, g.attrs, trainedAttrs);
}

/** The league starters' mean OVR (depth 1), for the talent thermostat (docs/05 §7.1). */
export async function startersMean(db: SqlExecutor): Promise<number> {
  const [r] = await db.query(
    `SELECT AVG(a.ovr) AS m FROM (SELECT DISTINCT player_id FROM depth_charts WHERE depth = 1) d
       JOIN player_attributes a USING (player_id) JOIN players p USING (player_id) WHERE p.status = 'ACTIVE'`,
  );
  return r?.['m'] == null ? content().draft.thermostat.target : Number(r['m']);
}

/**
 * The league's ability holders (docs/04 §12.3, docs/05 §7.2): % of the rostered players holding a
 * Legendary / an Elite, and positive abilities a starter (first on a depth chart). The number of
 * Legendary holders (D-20) counts the free agents too (T22-07, T2-24): in the off-season the
 * veterans between contracts are still the league's, and leaving them out read the count low at
 * the promotions (O1) and the draft, where the thermostat then doubled the rate.
 * @see docs/05 §7.2
 */
export async function leagueAbilityShares(db: SqlExecutor): Promise<LeagueAbilityShares> {
  const [r] = await db.query(
    `WITH roster AS (SELECT player_id FROM players WHERE status = 'ACTIVE' AND team_id IS NOT NULL),
          held AS (SELECT pa.player_id, pa.ability_id FROM player_abilities pa JOIN roster USING (player_id)),
          starters AS (SELECT DISTINCT d.player_id FROM depth_charts d JOIN roster USING (player_id) WHERE d.depth = 1)
     SELECT (SELECT COUNT(*) FROM roster) AS n, (SELECT COUNT(*) FROM starters) AS s,
            (SELECT json_group_array(json_array(player_id, ability_id)) FROM held) AS held,
            (SELECT json_group_array(player_id) FROM starters) AS st,
            (SELECT json_group_array(pa.player_id) FROM player_abilities pa JOIN players p USING (player_id)
              WHERE p.status IN ('ACTIVE', 'FA') AND pa.ability_id IN (SELECT value FROM json_each(?))) AS legend`,
    [JSON.stringify(content().abilities.filter((a) => a.rarity === 'LEGENDARY').map((a) => a.id))],
  );
  const rarity = new Map(content().abilities.map((a) => [a.id, a.rarity] as const));
  const held = JSON.parse(String(r!['held'])) as [number, string][];
  const starters = new Set(JSON.parse(String(r!['st'])) as number[]);
  const n = Math.max(1, Number(r!['n']));
  const holders = (x: string) => new Set(held.filter(([, id]) => rarity.get(id) === x).map(([p]) => p)).size;
  const positives = held.filter(([p, id]) => starters.has(p) && rarity.get(id) !== 'NEGATIVE').length;
  return {
    legendaryCount: new Set(JSON.parse(String(r!['legend'])) as number[]).size,
    legendaryPct: (100 * holders('LEGENDARY')) / n,
    elitePct: (100 * holders('ELITE')) / n,
    rarePct: (100 * holders('RARE')) / n,
    redPct: (100 * holders('NEGATIVE')) / n,
    positivePerStarter: positives / Math.max(1, starters.size),
  };
}
