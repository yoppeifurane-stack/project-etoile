/**
 * A talk, a session or an outing on the stage (docs/02 §11.4, §11.9, §16.3, T6-09, T6-10): the
 * partner (the one on the stage by default), an event when one is drawn — the slot waits for its
 * choice — else the plain one (an outing: her answer and how she enjoyed it), and the slot on.
 * @see docs/02_gdd.md §11.8
 */
import { dateResult, largerPoints } from '@etoile/core';
import { parseSeed } from '@etoile/engine';
import { turnState, type SqlExecutor } from '@etoile/persistence';
import type { ActionData, EventOutcome } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { keepPromise } from './messages.ts';
import { advanceDay, calendarData } from './day.ts';
import { addAffinity, castView, drawEvent, eventView, fill, likedLine, plainAction, resolveEvent } from './events.ts';
import { stageData } from './stage.ts';
import { shortTalkPoints, useShortTalk } from './shortTalk.ts';

/** @see docs/02 §11.4, §11.9 */
export async function stageAction(
  db: SqlExecutor,
  action: 'TALK' | 'COACHING' | 'OUTING',
  partner?: string,
  spot?: string,
  promise?: number,
  genre?: string,
  /** A short talk without topics (T19-04, docs/02 §17.2): once a day, half the affinity, no chapter. */
  short = false,
): Promise<ActionData> {
  const calendar = await calendarData(db);
  if (!calendar.actionSlot) throw new Error('not a slot for an action');
  if (short && action !== 'TALK') throw new Error('only a talk can be short');
  if (short) await useShortTalk(db, calendar.date);
  if (action === 'OUTING') {
    if (!partner || !spot) throw new Error('an outing needs a partner and a spot');
    return outing(db, partner, spot, promise, genre);
  }
  const who = action === 'TALK' ? (partner ?? (await stageData(db)).character?.playerId) : partner;
  // The GM's first talk (ADR-011): from now on the stage is drawn, the lead no longer kept on it.
  if (action === 'TALK') await db.execBatch([{ sql: "INSERT OR IGNORE INTO story_flags (scope, flag, value) VALUES ('GLOBAL', 'first_talk', 1)", params: [] }]);
  // A talk on a topic of a genre she likes (T15-08): 「話が合う」, her affinity a size larger.
  const liked = action === 'TALK' && who && !short ? await likesGenre(db, who, genre) : false;
  const pick = await drawEvent(db, calendar, action, who, undefined, liked, short);
  if (pick) return { event: await eventView(db, pick.event, pick.cast, undefined, liked) };
  const rel = content().relationship;
  const base = short ? shortTalkPoints() : action === 'TALK' ? rel.talkBase : rel.coachingBase;
  const plain = who ? await plainAction(db, who, liked ? largerPoints(base, rel) : base) : { reply: [], refused: false, lines: [] };
  const outcome = liked && who ? { ...plain, reply: [likedLine(await castView(db, { A: who }), calendar.date), ...plain.reply] } : plain;
  return { outcome, day: await advanceDay(db, action) };
}

/** Whether she (a main character) likes the topic's genre (`topicLikes`, T15-08). */
export async function likesGenre(db: SqlExecutor, playerId: string, genre: string | undefined): Promise<boolean> {
  if (!genre) return false;
  const [c] = await db.query('SELECT content_key FROM characters WHERE player_id = ?', [Number(playerId.slice(1))]);
  const def = c ? content().characters.find((x) => x.id === String(c['content_key'])) : undefined;
  return (def?.topicLikes ?? []).includes(genre as never);
}


/** An outing: her answer; a yes plays a date event of the spot if one is drawn, else her reaction. §11.9 */
async function outing(db: SqlExecutor, partner: string, spotId: string, promise?: number, genre?: string): Promise<ActionData> {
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
  // An outing on a topic of a genre she likes (T15-08): 「話が合う」, her affinity a size larger.
  const liked = kept ? false : await likesGenre(db, partner, genre);
  const pick = await drawEvent(db, calendar, 'OUTING', partner, spot.location, liked);
  if (pick) {
    await db.execBatch([log(pick.event.id)]);
    return { event: await eventView(db, pick.event, pick.cast, spot.location, liked), place: spot.location };
  }
  await db.execBatch([log()]);
  const reaction = r.reaction!;
  const line = dates.lines[reaction][r.line]!;
  const lines: EventOutcome['lines'][number][] = [];
  if (reaction !== 'BAD') {
    const base = content().relationship.affinity[dates.affinity[reaction]];
    const pts = liked ? largerPoints(base, content().relationship) : base;
    const a = await addAffinity(db, partner, pts);
    lines.push({ kind: 'AFFINITY', name: cast['A']?.name ?? '', points: pts, level: a.level, levelUp: a.levelUp });
  }
  const reply = [say(line.textJa, line.expression)];
  if (liked) reply.unshift(likedLine(cast, calendar.date));
  return { outcome: { reply, refused: false, lines }, cast, place: spot.location, day: await advanceDay(db, 'OUTING') };
}

/** The choice of the event on the stage; after a talk, a session or an outing, the slot goes on. §11.5 */
export async function chooseEvent(db: SqlExecutor, choice?: string): Promise<ActionData> {
  const calendar = await calendarData(db);
  const r = await resolveEvent(db, choice, calendar);
  if (!r) return {};
  if (r.trigger === 'AUTO' || r.trigger === 'LEARNING') return { outcome: r.outcome };
  return { outcome: r.outcome, day: await advanceDay(db, r.trigger) };
}
