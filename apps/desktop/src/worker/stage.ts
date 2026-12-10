/**
 * The stage (docs/06 §4.0, T6-05): the day's scene (the place, the time, the sky and the scene key
 * the background and the sound are asked by), who stands on it, and the notices beside it.
 * @see docs/06_ui_ux.md §4.0
 */
import { rivalAceOf } from './rival.ts';
import { shortTalksLeft } from './shortTalk.ts';
import { tailwindView } from './tailwind.ts';
import { pressView } from './press.ts';
import { addDays, afterGameLine, afterGameLocation, dayNumber, eveLine, type AfterGameResult, homeLine, isGameEve, homeTeamRatings, moraleFace, ovr, sceneKey, stageCharacter, storyBehindWeight, storyChaptersSeen, storyReady, stageDress, stageLocation, stageVariant, variantOutfit, weekGoal, type DaySlot, type PlayerArt } from '@etoile/core';
import { chosenOutfit, unlockedOutfits } from './costumes.ts';
import { decisionCard } from './decisions.ts';
import { parseSeed } from '@etoile/engine';
import { clubArt, loadPlans, loadTeam, playerBios, turnState, type SqlExecutor } from '@etoile/persistence';
import { goalNow } from './goals.ts';
import { chapterToShow } from './chapters.ts';
import type { GoalsView, OutingPartner, StageData, StageNotice } from '../ipc/protocol.ts';
import { calendarData } from './day.ts';
import { venueSceneView, venueViews } from './venues.ts';
import { content } from './content.ts';
import { eventContext, eventSettings, eventView, pendingEvent } from './events.ts';
import { lockedScene } from './letters.ts';
import { promises } from './messages.ts';

/** The slot before (the night before a day, the day before a night). */
const previousSlot = (date: string, slot: DaySlot) => (slot === 'NIGHT' ? { date, slot: 'DAY' as const } : { date: addDays(date, -1), slot: 'NIGHT' as const });

/** A player's active MAIN pictures by variant ('' = the base picture). */
export async function mainVariants(db: SqlExecutor, playerId: number): Promise<Map<string, { hash: string; crop: null; focal?: readonly [number, number] }>> {
  const rows = await db.query(
    "SELECT variant, asset_hash, crop_json FROM player_visual_slots WHERE player_id = ? AND slot = 'MAIN' AND active = 1",
    [playerId],
  );
  return new Map(
    rows.map((r) => {
      const crop = r['crop_json'] ? (JSON.parse(String(r['crop_json'])) as { focal?: [number, number] }) : {};
      return [String(r['variant']), { hash: String(r['asset_hash']), crop: null, ...(crop.focal ? { focal: crop.focal } : {}) }];
    }),
  );
}

/** Whom the GM can take out (the main characters first, then by level and name) and where. §11.9 */
async function outingChoices(db: SqlExecutor, userId: number, abbr: string): Promise<NonNullable<StageData['outing']>> {
  const defs = new Map(content().characters.map((c) => [c.id, c]));
  const rows = await db.query(
    `SELECT p.player_id, p.first_name, p.last_name, p.position, c.content_key, COALESCE(r.level, 1) AS level, COALESCE(r.points, 0) AS points, f.value AS dating,
            (SELECT COUNT(*) FROM injuries i WHERE i.player_id = p.player_id AND i.resolved = 0) AS hurt
       FROM players p LEFT JOIN characters c ON c.player_id = p.player_id LEFT JOIN relationships r ON r.player_id = p.player_id
       LEFT JOIN story_flags f ON f.scope = 'P' || p.player_id AND f.flag = 'dating'
      WHERE p.team_id = ? AND p.status = 'ACTIVE'`,
    [userId],
  );
  // Her picture on the card (T12-17): the imported one, else the generated portrait; the number.
  const bios = await playerBios(db, abbr);
  const arts = await clubArt(db, abbr);
  const partners = rows.map((r): OutingPartner => {
    const def = r['content_key'] === null ? undefined : defs.get(String(r['content_key']));
    const playerId = `P${Number(r['player_id'])}`;
    const bio = bios.get(playerId);
    const art = arts.get(playerId);
    return {
      playerId,
      name: def?.nicknameJa ?? `${String(r['first_name'])} ${String(r['last_name'])}`,
      position: String(r['position']),
      level: Number(r['level']),
      points: Number(r['points']),
      unique: def !== undefined,
      portrait: { seed: bio?.portraitSeed ?? Number(r['player_id']), appearance: bio?.appearance ?? ({} as OutingPartner['portrait']['appearance']) },
      ...(art ? { art } : {}),
      ...(bio?.jersey !== undefined ? { jersey: bio.jersey } : {}),
      ...(r['dating'] !== null && r['dating'] !== undefined ? { dating: true } : {}),
      ...(Number(r['hurt']) > 0 ? { away: 'INJURED' as const } : {}),
    };
  });
  // The ones who can go first; then the main characters, the closer, the name (T6-10).
  partners.sort(
    (a, b) => Number(Boolean(a.away)) - Number(Boolean(b.away)) || Number(b.unique) - Number(a.unique) || b.level - a.level || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
  // A spot an intimate spot took over (ADR-018: the night pool) is no longer one the GM asks to.
  const taken = new Set(content().venues.venues.flatMap((v) => (v.spot ? [v.spot] : [])));
  return { partners, spots: content().dates.spots.filter((x) => !taken.has(x.id)).map((x) => ({ id: x.id, name: x.nameJa, ...(x.descJa ? { desc: x.descJa } : {}), location: x.location })) };
}

/** The home's team (ADR-016, T12-03): the five ranks, the fatigue, the morale, the days to the game. @see docs/06 §4.0 */
async function homeTeam(db: SqlExecutor, userId: number, abbr: string, calendar: StageData['calendar']): Promise<NonNullable<StageData['team']>> {
  const c = content();
  const team = await loadTeam(db, abbr, c);
  const [fam] = await db.query('SELECT scheme_fam_off, scheme_fam_def FROM teams WHERE team_id = ?', [userId]);
  const values = homeTeamRatings(team, (p) => ovr(p, c.ratings), { OFF: Number(fam?.['scheme_fam_off'] ?? 0), DEF: Number(fam?.['scheme_fam_def'] ?? 0) });
  const [squad] = await db.query("SELECT AVG(season_fatigue) AS f, AVG(morale) AS m FROM players WHERE team_id = ? AND status = 'ACTIVE'", [userId]);
  const morale = Math.round(Number(squad?.['m'] ?? 50));
  const game = calendar.game && !calendar.game.played ? dayNumber(calendar.game.date) - dayNumber(calendar.date) : undefined;
  return {
    ranks: Object.entries(values).map(([key, value]) => ({ key: key as keyof typeof values, value, rank: rankLetter(value) })),
    fatigue: Math.round(Number(squad?.['f'] ?? 0)),
    morale,
    face: moraleFace(morale),
    ...(game !== undefined && game >= 0 ? { daysToGame: game } : {}),
  };
}

/** The goals on the home (T19-01): the season's from `goalNow`, the week's from the schedule and the practice plan. @see docs/02 §17.1 */
async function goalsView(db: SqlExecutor, userId: number, calendar: StageData['calendar']): Promise<GoalsView> {
  const g = await goalNow(db);
  const plan = (await loadPlans(db)).get(userId);
  const game = calendar.game ? { ...calendar.game, days: dayNumber(calendar.game.date) - dayNumber(calendar.date) } : undefined;
  return {
    season: { year: g.year, tier: g.progress.tier, current: g.progress.current, target: g.progress.target, met: g.progress.met, out: g.progress.out, reward: g.reward, celebrate: g.celebrate },
    week: weekGoal(game, plan ? (plan.auto ? 'AUTO' : plan.unit) : undefined),
  };
}

const rankLetter = (v: number) => (content().ratings.ranks.find((r) => v >= r.min) ?? content().ratings.ranks.at(-1)!).rank;

/**
 * Her picture dressed for the day (docs/11 §3.2): the MAIN variant for the dress (her outfits only,
 * T6-15; the season's on a casual day; the GM's choice first), else the base picture. Also the
 * MVP's picture after a game (T20-04).
 * @see docs/11 §3.2
 */
export async function dressedArt(db: SqlExecutor, abbr: string, id: number, kind: Parameters<typeof stageDress>[0], slot: DaySlot, home: boolean, date: string) {
  const base = (await clubArt(db, abbr)).get(`P${id}`);
  const all = await mainVariants(db, id);
  // Only the outfits she has (T6-15); the expressions of the base picture always.
  const have = await unlockedOutfits(db, id);
  const mains = new Map([...all].filter(([v]) => !variantOutfit(v) || have.has(variantOutfit(v))));
  const day = stageDress(kind, slot, home);
  const month = Number(date.slice(5, 7));
  const season = content().costumes.outfits.find((o) => o.id.startsWith('SEASON_') && o.months?.includes(month) && have.has(o.id) && mains.has(o.id));
  const dress = day === 'CASUAL' && season ? { season: season.id.slice('SEASON_'.length) } : day;
  const variant = stageVariant(new Set(mains.keys()), dress, undefined, await chosenOutfit(db, id));
  const shown = mains.get(variant);
  const art: PlayerArt | undefined = shown ? { ...base, MAIN: shown } : base;
  return { art, variant, shown };
}

/**
 * The night after the user's game today (T20-04): its result and the opponent's nickname; none on
 * another slot or day, or before the game is played.
 * @see docs/02 §17.4
 */
export async function afterGameOf(db: SqlExecutor, calendar: StageData['calendar']): Promise<{ result: AfterGameResult; opponent: string } | undefined> {
  if (!calendar.game?.played || !calendar.game.today || calendar.slot !== 'NIGHT') return undefined;
  const [m] = await db.query(
    `SELECT m.home_score, m.away_score, h.is_user AS home_user, h.nickname AS home_name, a.nickname AS away_name
       FROM matches m JOIN teams h ON h.team_id = m.home_team_id JOIN teams a ON a.team_id = m.away_team_id
      WHERE m.turn_code = ? AND m.status = 'FINAL' AND (h.is_user = 1 OR a.is_user = 1)
      ORDER BY m.match_id DESC LIMIT 1`,
    [calendar.turnCode],
  );
  if (!m) return undefined;
  const home = Number(m['home_user']) === 1;
  const mine = Number(home ? m['home_score'] : m['away_score']);
  const theirs = Number(home ? m['away_score'] : m['home_score']);
  return { result: mine > theirs ? 'WIN' : mine < theirs ? 'LOSS' : 'TIE', opponent: String(home ? m['away_name'] : m['home_name']) };
}

/** @see docs/06 §4.0 */
export async function stageData(db: SqlExecutor): Promise<StageData> {
  const st = await turnState(db);
  const calendar = await calendarData(db);
  const seed = parseSeed(st.masterSeed);
  // The night after the user's game (T20-04): a win celebrates, a loss is quiet.
  const after = await afterGameOf(db, calendar);
  const location = after
    ? afterGameLocation(after.result, calendar.away, calendar.date)
    : stageLocation({
        seed,
        date: calendar.date,
        slot: calendar.slot,
        kind: calendar.kind,
        turnCode: calendar.turnCode,
        away: calendar.away,
      });
  const [u] = await db.query('SELECT team_id, abbr, cash_m FROM teams WHERE is_user = 1');
  const userId = Number(u?.['team_id'] ?? 0);
  const abbr = String(u?.['abbr'] ?? '');
  // ③ The main characters on the active roster (one on the practice squad is off the stage: T7-16), weighted (① the event cast and ② a milestone come with T6-09).
  // The character layer at its least (docs/02 §14.1, T6-12): nobody on the stage, no outing.
  const settings = await eventSettings(db);
  const minimal = settings.display === 'MINIMAL';
  const cast = minimal ? [] : await db.query(
    `SELECT c.content_key, c.player_id FROM characters c JOIN players p ON p.player_id = c.player_id
      WHERE c.role = 'MAIN' AND p.team_id = ? AND p.status = 'ACTIVE' ORDER BY c.content_key`,
    [userId],
  );
  // The lead (ADR-011): her weight in the draw, and the stage hers until the GM's first talk.
  const lead = content().relationship.lead;
  const [talked] = await db.query("SELECT 1 AS x FROM story_flags WHERE scope = 'GLOBAL' AND flag = 'first_talk'");
  const leadHere = cast.some((r) => String(r['content_key']) === lead.character);
  // A main whose story could move on in a talk now weighs more (T7-16), read as of the slot's
  // start so that the stage does not change under an event that just closed in it.
  const ready = new Set<string>();
  // T19-06 (T15-11): a main behind the cast's mean in her story weighs more (`storyBehindWeight`).
  const behind = new Map<string, number>();
  if (cast.length > 1 && calendar.actionSlot) {
    const ctx = await eventContext(db, calendar, 'TALK');
    const today = await db.query('SELECT DISTINCT event_id FROM event_log WHERE date = ? AND slot = ?', [calendar.date, calendar.slot]);
    const seen = new Map(ctx.seen);
    for (const r of today) seen.delete(String(r['event_id']));
    const stories = content().events.filter((e) => e.kind === 'STORY' && e.trigger === 'TALK');
    for (const r of cast) if (storyReady(stories, { ...ctx, seen }, `P${Number(r['player_id'])}`)) ready.add(String(r['content_key']));
    const chapters = storyChaptersSeen(content().events, seen);
    const ids = cast.map((r) => String(r['content_key']));
    for (const id of ids) behind.set(id, storyBehindWeight(chapters, ids, id, content().relationship.storyBehindWeight));
  }
  const weightOf = (id: string) => (id === lead.character ? lead.stageWeight : (content().relationship.stageWeights[id] ?? 1)) * (ready.has(id) ? content().relationship.storyStageWeight : 1) * (behind.get(id) ?? 1);
  const who = stageCharacter({
    seed,
    date: calendar.date,
    slot: calendar.slot,
    previous: previousSlot(calendar.date, calendar.slot),
    ...(leadHere && !talked ? { cast: lead.character } : {}),
    candidates: cast.map((r) => ({ id: String(r['content_key']), weight: weightOf(String(r['content_key'])) })),
  });
  let character: StageData['character'];
  if (who) {
    const row = cast.find((r) => String(r['content_key']) === who)!;
    const playerId = `P${Number(row['player_id'])}`;
    const bio = (await playerBios(db, abbr)).get(playerId);
    const def = content().characters.find((x) => x.id === who);
    // The picture of the day (docs/11 §3.2): the MAIN variant for the dress, else the base picture.
    const { art, variant, shown } = await dressedArt(db, abbr, Number(row['player_id']), calendar.kind, calendar.slot, !calendar.away, calendar.date);
    if (art?.MAIN)
      await db.execBatch([
        {
          sql: `INSERT OR IGNORE INTO album_pictures (asset_hash, player_id, character_key, variant, kind, first_date)
                VALUES (?, ?, ?, ?, 'STAGE', ?)`,
          params: [art.MAIN.hash, Number(row['player_id']), who, shown ? variant : '', calendar.date],
        },
      ]);
    // Her affinity (the recommendation, T18-03) and her line on the home (home_lines.json).
    const [rel] = await db.query(
      `SELECT p.personality, COALESCE(r.level, 1) AS level, COALESCE(r.points, 0) AS points, f.value AS dating
         FROM players p LEFT JOIN relationships r ON r.player_id = p.player_id
         LEFT JOIN story_flags f ON f.scope = 'P' || p.player_id AND f.flag = 'dating'
        WHERE p.player_id = ?`,
      [Number(row['player_id'])],
    );
    const level = Number(rel?.['level'] ?? 1);
    const speaker = { key: who, personality: def?.personality ?? String(rel?.['personality'] ?? 'LEADER'), level, dating: rel?.['dating'] !== null && rel?.['dating'] !== undefined, romance: settings.romance, fanService: settings.fanService };
    // The night before a game she speaks of it (T20-01, matchday_lines.json), else her home line.
    const [opp] = calendar.game && !calendar.game.played && isGameEve(calendar.kind, calendar.slot) ? await db.query('SELECT nickname FROM teams WHERE abbr = ?', [calendar.game.opponent]) : [];
    // The opponent's ace by face inside the line the night before (T22-03).
    const rival = opp && !after && calendar.game ? await rivalAceOf(db, calendar.game.opponent) : undefined;
    const line = after
      ? afterGameLine(content().matchdayLines, who, speaker.personality, after.result, after.opponent, calendar.date)
      : opp
      ? eveLine(content().matchdayLines, speaker, String(opp['nickname']), calendar.date)
      : homeLine(content().homeLines, speaker, calendar.time, calendar.date, calendar.slot);
    if (bio)
      character = {
        id: who,
        level,
        points: Number(rel?.['points'] ?? 0),
        ...(line ? { line } : {}),
        ...(rival ? { rival } : {}),
        playerId,
        name: def?.nicknameJa ?? `${bio.firstName} ${bio.lastName}`,
        portrait: { seed: bio.portraitSeed, appearance: bio.appearance },
        ...(art ? { art } : {}),
        ...(bio.jersey !== undefined ? { jersey: bio.jersey } : {}),
      };
  }
  // A decision card (T21-06): a main character's expiring contract.
  const decision = await decisionCard(db);
  // The notices: the injured, the trade offers waiting, the contracts ending this year.
  const notices: StageNotice[] = [];
  for (const r of await db.query(
    `SELECT p.first_name, p.last_name, i.weeks_out FROM injuries i JOIN players p ON p.player_id = i.player_id
      WHERE i.resolved = 0 AND p.team_id = ? ORDER BY i.weeks_out DESC, p.player_id LIMIT 3`,
    [userId],
  ))
    notices.push({ kind: 'INJURY', name: `${String(r['first_name'])} ${String(r['last_name'])}`, weeks: Number(r['weeks_out']) });
  const [offers] = await db.query(`SELECT COUNT(*) AS n FROM trades WHERE status = 'PROPOSED' AND team_b_id = ? AND turn_index = ?`, [userId, st.turnIndex]);
  if (Number(offers?.['n'] ?? 0) > 0) notices.push({ kind: 'TRADE', count: Number(offers!['n']) });
  const [ending] = await db.query(
    `SELECT COUNT(*) AS n FROM contracts k JOIN seasons s ON s.season_id = k.start_season_id
      WHERE k.status = 'ACTIVE' AND k.team_id = ? AND s.year + k.years - 1 = ?`,
    [userId, st.year],
  );
  if (Number(ending?.['n'] ?? 0) > 0) notices.push({ kind: 'CONTRACT', count: Number(ending!['n']) });
  const pending = await pendingEvent(db);
  const locked = await lockedScene(db);
  const kept = minimal ? [] : await promises(db);
  const outing = calendar.actionSlot && !minimal ? await outingChoices(db, userId, abbr) : undefined;
  const venues = calendar.actionSlot && !minimal ? { facility: await venueViews(db, 'FACILITY'), outside: await venueViews(db, 'OUTSIDE') } : undefined;
  const venueScene = await venueSceneView(db);
  // The press conference after the club's last game (T15-09).
  const press = await pressView(db);
  // The memorial picture the user hung on the stage (T6-13): shown while nobody stands there.
  const [hung] = await db.query(
    "SELECT m.asset_hash FROM game_settings g JOIN memorial_art m ON m.memorial_id = CAST(g.value AS INTEGER) WHERE g.key = 'stageMemorial' AND m.asset_hash IS NOT NULL",
  );
  const chapter = await chapterToShow(db);
  const firstHour = calendar.skipGuide ? undefined : await firstHourFacts(db, userId);
  return {
    goals: await goalsView(db, userId, calendar),
    shortTalk: await shortTalksLeft(db, calendar.date),
    ...(await tailwindView(db).then((tw) => (tw ? { tailwind: tw } : {}))),
    ...(chapter ? { chapter } : {}),
    team: await homeTeam(db, userId, abbr, calendar),
    ...(hung ? { memorial: String(hung['asset_hash']) } : {}),
    settings,
    ...(firstHour ? { firstHour } : {}),
    ...(outing ? { outing } : {}),
    ...(venues ? { venues } : {}),
    ...(venueScene ? { venueScene } : {}),
    calendar,
    scene: { location, time: calendar.time, weather: calendar.weather, key: sceneKey(location, calendar.time, calendar.weather) },
    ...(after ? { afterGame: after.result } : {}),
    ...(character ? { character } : {}),
    cash: Number(u?.['cash_m'] ?? 0),
    notices,
    ...(decision ? { decision } : {}),
    ...(pending ? { event: { ...(await eventView(db, pending.event, pending.cast, pending.place, pending.liked)), ...(pending.letter ? { letter: true } : {}) } } : {}),
    ...(locked ? { lockedScene: locked } : {}),
    ...(kept.length ? { promises: kept } : {}),
    ...(press ? { press } : {}),
  };
}

/**
 * The first hour's facts (T22-05, docs/02 §17.7), from the save alone so that a save made midway
 * goes on from there: the prologue (`eva_opening`) seen, the GM's first talk, an outing. None once
 * the user's first game (the first preseason game) is played.
 * @see docs/02_gdd.md §17.7
 */
export async function firstHourFacts(db: SqlExecutor, userId: number): Promise<StageData['firstHour']> {
  const [played] = await db.query(
    "SELECT COUNT(*) AS n FROM matches WHERE status = 'FINAL' AND (home_team_id = ? OR away_team_id = ?)",
    [userId, userId],
  );
  if (Number(played?.['n'] ?? 0) > 0) return undefined;
  const [r] = await db.query(
    `SELECT (SELECT COUNT(*) FROM event_log WHERE event_id = 'eva_opening') AS opening,
            (SELECT COUNT(*) FROM story_flags WHERE scope = 'GLOBAL' AND flag = 'first_talk') AS talked,
            (SELECT COUNT(*) FROM outings) AS outing`,
  );
  const met = await prologueMain(db);
  return { opening: Number(r?.['opening'] ?? 0) > 0, talked: Number(r?.['talked'] ?? 0) > 0, outing: Number(r?.['outing'] ?? 0) > 0, ...(met ? { met } : {}) };
}

/**
 * The main met in the prologue (T24-04): the content id of the opening's lead (`A` of
 * `eva_opening` in the event log); none if it was not read or she is not a main of this save.
 * @see docs/02_gdd.md §10.15, §17.7
 */
async function prologueMain(db: SqlExecutor): Promise<string | undefined> {
  const [log] = await db.query("SELECT cast_json FROM event_log WHERE event_id = 'eva_opening' ORDER BY log_id LIMIT 1");
  if (!log) return undefined;
  const lead = (JSON.parse(String(log['cast_json'])) as Record<string, string>)['A'];
  if (!lead || !/^P\d+$/.test(lead)) return undefined;
  const [c] = await db.query('SELECT content_key FROM characters WHERE player_id = ?', [Number(lead.slice(1))]);
  return c?.['content_key'] ? String(c['content_key']) : undefined;
}
