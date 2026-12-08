/**
 * The intimate spots on the save (ADR-018, docs/02 §11.13): the recovery facility's level and its
 * works, who is at each spot today and who invites the GM, and a visit — the log, her affinity,
 * her fatigue, the week's limit. At the night pool a date event of hers may be drawn instead of the
 * plain scene (ADR-018: the old date spot moved here).
 * @see docs/02_gdd.md §11.13, docs/08_data_model.md §9
 */
import { mondayOf, scenePrompt, studyTierCap, venueChoice, venueScene, venueStates, type VenueCandidate, type VenueSceneInput } from '@etoile/core';
import type { VenueId, VenuePlace } from '@etoile/content';
import { parseSeed } from '@etoile/engine';
import { turnState, type SqlExecutor } from '@etoile/persistence';
import type { ActionData, EventLine, EventOutcome, EventView, SceneCatalog, SceneCharacterView, VenueSceneView, VenueView } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { keepPromise } from './messages.ts';
import { advanceDay, calendarData } from './day.ts';
import { addAffinity, castView, drawEvent, eventSettings, eventView, fill } from './events.ts';

const num = (id: string) => Number(id.slice(1));

/** The recovery facility of the user's club: its level, and the next one under way (ADR-018). */
export async function recoveryFacility(db: SqlExecutor): Promise<{ readonly level: number; readonly upgradingTo?: number; readonly completeTurn?: number }> {
  const [r] = await db.query("SELECT f.level, f.upgrading_to, f.complete_turn_index FROM facilities f JOIN teams t USING (team_id) WHERE t.is_user = 1 AND f.kind = 'RECOVERY'");
  if (!r) return { level: content().venues.facility.start };
  return {
    level: Number(r['level']),
    ...(r['upgrading_to'] !== null ? { upgradingTo: Number(r['upgrading_to']), completeTurn: Number(r['complete_turn_index']) } : {}),
  };
}

/** The mains on the user's club as candidates: personality, level, visits this calendar week. */
async function candidates(db: SqlExecutor, date: string): Promise<VenueCandidate[]> {
  const monday = mondayOf(date);
  const rows = await db.query(
    `SELECT p.player_id, p.personality, COALESCE(r.level, 1) AS level,
            (SELECT COUNT(*) FROM venue_visits v WHERE v.player_id = p.player_id AND v.accepted = 1 AND v.date >= ? AND v.date <= ?) AS visits
       FROM players p JOIN teams t ON t.team_id = p.team_id JOIN characters c ON c.player_id = p.player_id
       LEFT JOIN relationships r ON r.player_id = p.player_id
      WHERE t.is_user = 1 AND p.status = 'ACTIVE' AND c.role = 'MAIN'
      ORDER BY p.player_id`,
    [monday, date],
  );
  return rows.map((r) => ({ playerId: `P${Number(r['player_id'])}`, personality: String(r['personality']), level: Number(r['level']), visitsThisWeek: Number(r['visits']) }));
}

/** The spots of a place in this slot (docs/02 §11.13): open or locked, who is there, who invites. */
export async function venueViews(db: SqlExecutor, place: VenuePlace): Promise<VenueView[]> {
  const calendar = await calendarData(db);
  const settings = await eventSettings(db);
  const seed = parseSeed((await turnState(db)).masterSeed);
  const states = venueStates(
    {
      seed,
      date: calendar.date,
      slot: calendar.slot,
      place,
      facilityLevel: (await recoveryFacility(db)).level,
      fanService: settings.fanService,
      candidates: calendar.actionSlot ? await candidates(db, calendar.date) : [],
    },
    content().venues,
  );
  const ids = [...new Set(states.flatMap((s) => s.present))];
  const cast = await castView(db, Object.fromEntries(ids.map((id, i) => [String(i), id])));
  const who = (id: string) => Object.values(cast).find((c) => c.playerId === id);
  return states.map((s) => ({
    id: s.venue.id,
    name: s.venue.nameJa,
    tier: s.venue.tier,
    location: s.venue.location,
    ...(s.venue.facilityLevel !== undefined ? { facilityLevel: s.venue.facilityLevel } : {}),
    ...(s.locked ? { locked: s.locked } : {}),
    present: s.present.flatMap((id) => {
      const c = who(id);
      return c ? [{ ...c, invites: s.inviters.includes(id) }] : [];
    }),
  }));
}

/**
 * Going with the main who invited the GM (docs/02 §11.13): the visit's log, her affinity (`M`), her
 * fatigue (`fatigueRecover`), then the scene — or, at the night pool, a date event of hers.
 * @see docs/02 §11.13
 */
export async function visitVenue(db: SqlExecutor, venueId: string, partner: string, promise?: number): Promise<ActionData> {
  const calendar = await calendarData(db);
  if (!calendar.actionSlot) throw new Error('not a slot for an action');
  const v = content().venues.venues.find((x) => x.id === venueId);
  if (!v) throw new Error(`unknown spot ${venueId}`);
  const view = (await venueViews(db, v.place)).find((x) => x.id === v.id);
  if (!view || view.locked) throw new Error(`${venueId} is not open`);
  // A promise (T15-04) is her invite, made in a message: it holds whoever is there now.
  if (promise !== undefined) await db.execBatch([await keepPromise(db, promise, 'VENUE', v.id, partner)]);
  else if (!view.present.some((p) => p.playerId === partner && p.invites)) throw new Error(`${partner} has not invited the GM to ${venueId}`);
  const rules = content().venues.rules;
  const log = (event?: string) => ({
    sql: 'INSERT INTO venue_visits (date, slot, player_id, venue, accepted, choice) VALUES (?, ?, ?, ?, 1, ?)',
    params: [calendar.date, calendar.slot, num(partner), v.id, event ? `EVENT:${event}` : null],
  });
  const fatigue = { sql: 'UPDATE players SET season_fatigue = MAX(0, season_fatigue - ?) WHERE player_id = ?', params: [rules.fatigueRecover, num(partner)] };
  // The night pool keeps the date events of the old spot (ADR-018): drawn as an outing would.
  if (v.spot) {
    const pick = await drawEvent(db, calendar, 'OUTING', partner, v.location);
    if (pick) {
      await db.execBatch([log(pick.event.id), fatigue]);
      return { event: await eventView(db, pick.event, pick.cast, v.location), place: v.location };
    }
  }
  // The scene waits for its choice (the effects come with it, `chooseVenue`); a reload shows it again.
  await db.execBatch([log()]);
  return {};
}

/** The scene's input: the visit, her personality and level, dating, the save's romance setting. */
async function sceneInput(db: SqlExecutor, visit: { date: string; slot: string; venue: VenueId; playerId: number }): Promise<VenueSceneInput> {
  const [p] = await db.query(
    `SELECT p.personality, COALESCE(r.level, 1) AS level,
            EXISTS (SELECT 1 FROM story_flags f WHERE f.scope = 'P' || p.player_id AND f.flag = 'dating') AS dating
       FROM players p LEFT JOIN relationships r ON r.player_id = p.player_id WHERE p.player_id = ?`,
    [visit.playerId],
  );
  return {
    seed: parseSeed((await turnState(db)).masterSeed),
    date: visit.date,
    slot: visit.slot,
    venue: visit.venue,
    partner: { playerId: `P${visit.playerId}`, personality: String(p?.['personality'] ?? 'LEADER'), level: Number(p?.['level'] ?? 1), dating: Number(p?.['dating'] ?? 0) === 1 },
    romance: (await eventSettings(db)).romance,
  };
}

/** The visit of this slot still waiting for its choice. */
async function pendingVisit(db: SqlExecutor) {
  const calendar = await calendarData(db);
  const [r] = await db.query('SELECT visit_id, date, slot, venue, player_id, photo_hash FROM venue_visits WHERE date = ? AND slot = ? AND accepted = 1 AND choice IS NULL ORDER BY visit_id DESC LIMIT 1', [calendar.date, calendar.slot]);
  return r
    ? { id: Number(r['visit_id']), date: String(r['date']), slot: String(r['slot']), venue: String(r['venue']) as VenueId, playerId: Number(r['player_id']), ...(r['photo_hash'] !== null ? { photo: String(r['photo_hash']) } : {}) }
    : undefined;
}

/** A main character as the scene photos know her (T13-03). */
function sceneCharacter(key: string): SceneCharacterView | undefined {
  const c = content().characters.find((x) => x.id === key);
  return c ? { key: c.id, name: c.nicknameJa, firstName: c.firstName, lastName: c.lastName } : undefined;
}

/**
 * The scene photos' mains and the spots the save's fan-service setting shows (ADR-018, docs/11 §12),
 * and the highest study-photo tier (ADR-023, docs/11 §13).
 * @see docs/11 §12
 */
export async function sceneCatalog(db: SqlExecutor): Promise<SceneCatalog> {
  const settings = await eventSettings(db);
  const mains = content().characters.filter((c) => c.role === 'MAIN');
  return {
    characters: mains.flatMap((c) => sceneCharacter(c.id) ?? []),
    venues: settings.display === 'MINIMAL'
      ? []
      : content().venues.venues.filter((v) => v.tier <= settings.fanService).map((v) => ({ id: v.id, name: v.nameJa, tier: v.tier, location: v.location })),
    // The study photos' tiers (ADR-023): none at the 「最小」 display.
    studyCap: settings.display === 'MINIMAL' ? 0 : studyTierCap(settings.fanService),
  };
}

/** The scene on the stage (docs/02 §11.13): the four lines and the choice, until chosen. */
export async function venueSceneView(db: SqlExecutor): Promise<VenueSceneView | undefined> {
  const visit = await pendingVisit(db);
  if (!visit) return undefined;
  const v = content().venues.venues.find((x) => x.id === visit.venue)!;
  const cast = await castView(db, { A: `P${visit.playerId}` });
  const s = venueScene(await sceneInput(db, visit), content().sceneLines);
  const [c] = await db.query('SELECT content_key FROM characters WHERE player_id = ?', [visit.playerId]);
  const character = c ? sceneCharacter(String(c['content_key'])) : undefined;
  // The photo of her last visit there: not shown twice in a row when they start over (docs/11 §12).
  const [last] = await db.query(
    'SELECT photo_hash FROM venue_visits WHERE player_id = ? AND venue = ? AND visit_id < ? AND photo_hash IS NOT NULL ORDER BY visit_id DESC LIMIT 1',
    [visit.playerId, visit.venue, visit.id],
  );
  return {
    venue: v.id,
    title: v.nameJa,
    location: v.location,
    cast,
    lines: s.lines.map((l) => line(l, cast, v.nameJa)),
    choices: s.choices.map((c) => ({ id: c.id, text: fill(c.textJa.replaceAll('{spot}', v.nameJa), cast), ...(c.decline ? { decline: true } : {}) })),
    ...(character ? { character } : {}),
    ...(visit.photo ? { photo: visit.photo } : {}),
    ...(last ? { lastPhoto: String(last['photo_hash']) } : {}),
    visit: `${(await turnState(db)).masterSeed}|${visit.date}|${visit.slot}|${visit.id}`,
  };
}

/**
 * A scene photo's English prompt for a main and a place (docs/11 §12, T13-04): her looks and the
 * save's FACE SHEET, the place's sheet, three gestures by `seed`, the outfit, style and rules.
 * @see docs/11 §12
 */
export async function scenePromptOf(db: SqlExecutor, character: string, venue: string, seed: string): Promise<string> {
  const c = content().characters.find((x) => x.id === character);
  const v = content().venues.venues.find((x) => x.id === venue);
  if (!c || !v) throw new Error(`unknown character or place: ${character} ${venue}`);
  const [face] = await db.query('SELECT value FROM game_settings WHERE key = ?', [`faceSheet:${character}`]);
  const faceSheet = face?.['value'] === undefined || face['value'] === null ? undefined : String(face['value']);
  return scenePrompt({
    name: `${c.firstName} ${c.lastName}`,
    position: c.position,
    looks: c.looks.en ?? '',
    faceSheet,
    place: { ...v.photo, tier: v.tier },
    shared: content().venues.photo,
    seed,
  });
}

/** Records the photo the waiting scene shows (docs/08 §9 `photo_hash`; chosen on screen from art.db). */
export async function setVenuePhoto(db: SqlExecutor, hash: string): Promise<void> {
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error('not a picture hash');
  const visit = await pendingVisit(db);
  if (!visit) return;
  await db.execBatch([{ sql: 'UPDATE venue_visits SET photo_hash = ? WHERE visit_id = ?', params: [hash, visit.id] }]);
}

const line = (l: { speaker: string; textJa: string; expression?: string }, cast: EventView['cast'], spot: string): EventLine => ({
  speaker: l.speaker,
  ...(l.speaker === 'A' && cast['A'] ? { name: cast['A'].name } : {}),
  text: fill(l.textJa.replaceAll('{spot}', spot), cast),
  ...(l.expression ? { expression: l.expression } : {}),
});

/**
 * Settles the waiting scene (none chosen: the declining choice): her affinity (the visit's `M` and
 * the choice's), her fatigue, the log. The slot is the caller's to move on.
 * @see docs/02 §11.13
 */
export async function settleVenue(db: SqlExecutor, choiceId?: string): Promise<{ outcome: EventOutcome; cast: EventView['cast']; place: string } | undefined> {
  const visit = await pendingVisit(db);
  if (!visit) return undefined;
  const v = content().venues.venues.find((x) => x.id === visit.venue)!;
  const rules = content().venues.rules;
  const rel = content().relationship;
  const r = venueChoice(await sceneInput(db, visit), choiceId, content().sceneLines);
  const partner = `P${visit.playerId}`;
  const pts = rel.affinity[rules.affinity] + (r.affinity ? rel.affinity[r.affinity] : 0);
  await db.execBatch([
    { sql: 'UPDATE venue_visits SET choice = ? WHERE visit_id = ?', params: [r.choice.id, visit.id] },
    { sql: 'UPDATE players SET season_fatigue = MAX(0, season_fatigue - ?) WHERE player_id = ?', params: [rules.fatigueRecover, visit.playerId] },
  ]);
  const a = await addAffinity(db, partner, pts);
  const cast = await castView(db, { A: partner });
  return {
    cast,
    place: v.location,
    outcome: {
      reply: r.reply.map((l) => line(l, cast, v.nameJa)),
      refused: false,
      lines: [{ kind: 'AFFINITY', name: cast['A']?.name ?? '', points: pts, level: a.level, levelUp: a.levelUp }],
    },
  };
}

/** The choice of the waiting scene, then the slot goes on. @see docs/02 §11.13 */
export async function chooseVenue(db: SqlExecutor, choiceId?: string): Promise<ActionData> {
  const s = await settleVenue(db, choiceId);
  if (!s) return {};
  return { outcome: s.outcome, cast: s.cast, place: s.place, day: await advanceDay(db, 'VENUE') };
}
