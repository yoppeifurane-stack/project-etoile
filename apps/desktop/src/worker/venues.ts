/**
 * The intimate spots on the save (ADR-018, docs/02 §11.13): the recovery facility's level and its
 * works, who is at each spot today and who invites the GM, and a visit — the log, her affinity,
 * her fatigue, the week's limit. At the night pool a date event of hers may be drawn instead of the
 * plain scene (ADR-018: the old date spot moved here).
 * @see docs/02_gdd.md §11.13, docs/08_data_model.md §9
 */
import { mondayOf, venueStates, type VenueCandidate } from '@etoile/core';
import type { VenuePlace } from '@etoile/content';
import { parseSeed } from '@etoile/engine';
import { turnState, type SqlExecutor } from '@etoile/persistence';
import type { ActionData, EventOutcome, VenueView } from '../ipc/protocol.ts';
import { content } from './content.ts';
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
export async function visitVenue(db: SqlExecutor, venueId: string, partner: string): Promise<ActionData> {
  const calendar = await calendarData(db);
  if (!calendar.actionSlot) throw new Error('not a slot for an action');
  const v = content().venues.venues.find((x) => x.id === venueId);
  if (!v) throw new Error(`unknown spot ${venueId}`);
  const view = (await venueViews(db, v.place)).find((x) => x.id === v.id);
  if (!view || view.locked) throw new Error(`${venueId} is not open`);
  if (!view.present.some((p) => p.playerId === partner && p.invites)) throw new Error(`${partner} has not invited the GM to ${venueId}`);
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
  await db.execBatch([log(), fatigue]);
  const cast = await castView(db, { A: partner });
  const pts = content().relationship.affinity[rules.affinity];
  const a = await addAffinity(db, partner, pts);
  const outcome: EventOutcome = {
    reply: [{ speaker: 'NARRATION', text: fill(v.visitJa, cast) }],
    refused: false,
    lines: [{ kind: 'AFFINITY', name: cast['A']?.name ?? '', points: pts, level: a.level, levelUp: a.levelUp }],
  };
  return { outcome, cast, place: v.location, day: await advanceDay(db, 'VENUE') };
}
