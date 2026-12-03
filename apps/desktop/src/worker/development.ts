/**
 * The players' week (T4-03, docs/08 §13.1 ④⑥ and O1's ②): growth by practice and snaps up to the
 * hidden caps, condition, season fatigue, morale and popularity; at O1 the year's decline, the
 * history and retirements. Statements only, written with the rest of the turn.
 * @see docs/02_gdd.md §6, docs/08_data_model.md §13.1
 */
import {
  ageIn,
  annualDecline,
  archetype,
  initialCaps,
  nextCondition,
  nextFatigue,
  nextMorale,
  nextPopularity,
  ovr,
  retirementChance,
  turnPhase,
  weeklyGrowth,
  type Award,
} from '@etoile/core';
import { createRng, type Attrs, type PlayerSnapshot } from '@etoile/engine';
import {
  activeInjuries,
  devStatements,
  historyStatement,
  loadDevRows,
  playerIdOf,
  retireStatements,
  seasonGames,
  seriouslyInjured,
  turnLines,
  type SqlExecutor,
  type SqlStatement,
  type TurnState,
} from '@etoile/persistence';
import { content } from './content.ts';

export interface DevelopmentOut {
  readonly statements: SqlStatement[];
  /** Players who retired this turn (O1), by club. */
  readonly retired: readonly { readonly team: string; readonly name: string; readonly age: number }[];
}

/** @see docs/02 §6 */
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
  const rows = await loadDevRows(db);
  const lines = await turnLines(db, st.seasonId, st.turnCode);
  const hurt = await activeInjuries(db);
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

  const rng = createRng(master, `development-${st.turnIndex}`);
  const statements: SqlStatement[] = [];
  const retired: { team: string; name: string; age: number }[] = [];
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
    const caps =
      p.caps ?? initialCaps(p.attrs, p.ovr, p.potential, dev, createRng(master, `caps-${p.playerId}`));
    let attrs = p.attrs;
    let exp = p.exp;
    const line = lines.get(p.playerId);
    const injured = hurt.has(`P${p.playerId}`);
    const grows = phase !== 'OFFSEASON' && !injured;
    if (grows) {
      const g = weeklyGrowth({ age, growthType: p.growthType, potential: p.potential, attrs, caps, exp }, line?.snaps ?? 0, dev);
      attrs = g.attrs;
      exp = g.exp;
    }
    if (o1) {
      attrs = annualDecline({ age, position: p.position, growthType: p.growthType, attrs }, dev, rng);
      statements.push(historyStatement(p.playerId, st.seasonId, 'O1', attrs, ovr(snap(attrs), c.ratings)));
      const chance = retirementChance(
        { age, ovr: ovr(snap(attrs), c.ratings), seriousInjury: serious.has(p.playerId), personality: p.personality },
        dev,
      );
      if (rng.chance(chance)) {
        statements.push(...retireStatements(p.playerId, st.seasonId));
        retired.push({ team: p.team, name: p.name, age });
        continue;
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
    const fatigue = o1 ? 0 : nextFatigue(p.fatigue, line?.snaps ?? 0, dev);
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
  return { statements, retired };
}
