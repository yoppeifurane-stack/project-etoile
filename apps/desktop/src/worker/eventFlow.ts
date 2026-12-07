/**
 * A talk, a session or an outing on the stage (docs/02 §11.4, §11.9, §16.3, T6-09, T6-10): the
 * partner (the one on the stage by default), an event when one is drawn — the slot waits for its
 * choice — else the plain one (an outing: her answer and how she enjoyed it), and the slot on.
 * @see docs/02_gdd.md §11.8
 */
import { dateResult } from '@etoile/core';
import { parseSeed } from '@etoile/engine';
import { turnState, type SqlExecutor } from '@etoile/persistence';
import type { ActionData, EventOutcome } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { keepPromise } from './messages.ts';
import { advanceDay, calendarData } from './day.ts';
import { addAffinity, castView, drawEvent, eventView, fill, plainAction, resolveEvent } from './events.ts';
import { stageData } from './stage.ts';

/** @see docs/02 §11.4, §11.9 */
export async function stageAction(db: SqlExecutor, action: 'TALK' | 'COACHING' | 'OUTING', partner?: string, spot?: string, promise?: number): Promise<ActionData> {
  const calendar = await calendarData(db);
  if (!calendar.actionSlot) throw new Error('not a slot for an action');
  if (action === 'OUTING') {
    if (!partner || !spot) throw new Error('an outing needs a partner and a spot');
    return outing(db, partner, spot, promise);
  }
  const who = action === 'TALK' ? (partner ?? (await stageData(db)).character?.playerId) : partner;
  // The GM's first talk (ADR-011): from now on the stage is drawn, the lead no longer kept on it.
  if (action === 'TALK') await db.execBatch([{ sql: "INSERT OR IGNORE INTO story_flags (scope, flag, value) VALUES ('GLOBAL', 'first_talk', 1)", params: [] }]);
  const pick = await drawEvent(db, calendar, action, who);
  if (pick) return { event: await eventView(db, pick.event, pick.cast) };
  const rel = content().relationship;
  const outcome = who ? await plainAction(db, who, action === 'TALK' ? rel.talkBase : rel.coachingBase) : { reply: [], refused: false, lines: [] };
  return { outcome, day: await advanceDay(db, action) };
}

/** An outing: her answer; a yes plays a date event of the spot if one is drawn, else her reaction. §11.9 */
async function outing(db: SqlExecutor, partner: string, spotId: string, promise?: number): Promise<ActionData> {
  const calendar = await calendarData(db);
  const dates = content().dates;
  const spot = dates.spots.find((x) => x.id === spotId);
  if (!spot) throw new Error(`unknown spot ${spotId}`);
  const [p] = await db.query(
    `SELECT p.personality, c.content_key, COALESCE(r.level, 1) AS level FROM players p JOIN teams t ON t.team_id = p.team_id
       LEFT JOIN characters c ON c.player_id = p.player_id LEFT JOIN relationships r ON r.player_id = p.player_id
      WHERE p.player_id = ? AND t.is_user = 1 AND p.status = 'ACTIVE'`,
    [Number(partner.slice(1))],
  );
  if (!p) throw new Error(`${partner} is not on the club`);
  // Hurt, she cannot go out today (T12-17: her card is dark).
  const [hurt] = await db.query('SELECT 1 AS x FROM injuries WHERE player_id = ? AND resolved = 0 LIMIT 1', [Number(partner.slice(1))]);
  if (hurt) throw new Error(`${partner} is hurt`);
  const def = p['content_key'] === null ? undefined : content().characters.find((c) => c.id === String(p['content_key']));
  const seed = parseSeed((await turnState(db)).masterSeed);
  // A promise (T15-04): she asked, so she says yes; it is kept with the outing.
  const kept = promise !== undefined ? await keepPromise(db, promise, 'OUTING', spot.id, partner) : undefined;
  const r = dateResult(
    {
      seed,
      date: calendar.date,
      slot: calendar.slot,
      partner: {
        playerId: partner,
        personality: String(p['personality']),
        level: Number(p['level']),
        ...(def?.dateLikes ? { likes: def.dateLikes } : {}),
        ...(def?.dateDislikes ? { dislikes: def.dateDislikes } : {}),
      },
      spot: spot.id,
      ...(kept ? { invited: true } : {}),
    },
    dates,
  );
  if (kept) await db.execBatch([kept]);
  const log = (event?: string) => ({
    sql: 'INSERT INTO outings (date, slot, player_id, spot, accepted, reaction, event_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
    params: [calendar.date, calendar.slot, Number(partner.slice(1)), spot.id, r.accepted ? 1 : 0, r.reaction ?? null, event ?? null],
  });
  const cast = await castView(db, { A: partner });
  const say = (text: string, expression?: string): EventOutcome['reply'][number] => ({
    speaker: 'A',
    name: cast['A']?.name ?? '',
    text: fill(text.replaceAll('{spot}', spot.nameJa), cast),
    ...(expression ? { expression } : {}),
  });
  if (!r.accepted) {
    await db.execBatch([log()]);
    const line = dates.lines.REFUSE[r.line]!;
    // She says no: the night is the GM's own (a rest).
    return { outcome: { reply: [say(line.textJa, line.expression)], refused: true, lines: [] }, cast, day: await advanceDay(db, 'REST') };
  }
  // A date event of the spot replaces the plain reaction (its own effects).
  const pick = await drawEvent(db, calendar, 'OUTING', partner, spot.location);
  if (pick) {
    await db.execBatch([log(pick.event.id)]);
    return { event: await eventView(db, pick.event, pick.cast, spot.location), place: spot.location };
  }
  await db.execBatch([log()]);
  const reaction = r.reaction!;
  const line = dates.lines[reaction][r.line]!;
  const lines: EventOutcome['lines'][number][] = [];
  if (reaction !== 'BAD') {
    const pts = content().relationship.affinity[dates.affinity[reaction]];
    const a = await addAffinity(db, partner, pts);
    lines.push({ kind: 'AFFINITY', name: cast['A']?.name ?? '', points: pts, level: a.level, levelUp: a.levelUp });
  }
  return { outcome: { reply: [say(line.textJa, line.expression)], refused: false, lines }, cast, place: spot.location, day: await advanceDay(db, 'OUTING') };
}

/** The choice of the event on the stage; after a talk, a session or an outing, the slot goes on. §11.5 */
export async function chooseEvent(db: SqlExecutor, choice?: string): Promise<ActionData> {
  const calendar = await calendarData(db);
  const r = await resolveEvent(db, choice, calendar);
  if (!r) return {};
  if (r.trigger === 'AUTO' || r.trigger === 'LEARNING') return { outcome: r.outcome };
  return { outcome: r.outcome, day: await advanceDay(db, r.trigger) };
}
