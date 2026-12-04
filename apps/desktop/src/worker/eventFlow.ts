/**
 * A talk or a session on the stage (docs/02 §11.4, §16.3, T6-09): the partner (the one on the stage
 * by default), an event when one is drawn — the slot waits for its choice — else the plain one, and
 * the slot on.
 * @see docs/02_gdd.md §11.8
 */
import type { SqlExecutor } from '@etoile/persistence';
import type { ActionData } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { advanceDay, calendarData } from './day.ts';
import { drawEvent, eventView, plainAction, resolveEvent } from './events.ts';
import { stageData } from './stage.ts';

/** @see docs/02 §11.4 */
export async function stageAction(db: SqlExecutor, action: 'TALK' | 'COACHING', partner?: string): Promise<ActionData> {
  const calendar = await calendarData(db);
  if (!calendar.actionSlot) throw new Error('not a slot for an action');
  const who = action === 'TALK' ? (partner ?? (await stageData(db)).character?.playerId) : partner;
  const pick = await drawEvent(db, calendar, action, who);
  if (pick) return { event: await eventView(db, pick.event, pick.cast) };
  const rel = content().relationship;
  const outcome = who ? await plainAction(db, who, action === 'TALK' ? rel.talkBase : rel.coachingBase) : { reply: [], refused: false, lines: [] };
  return { outcome, day: await advanceDay(db, action) };
}

/** The choice of the event on the stage; after a talk or a session, the slot goes on. §11.5 */
export async function chooseEvent(db: SqlExecutor, choice?: string): Promise<ActionData> {
  const calendar = await calendarData(db);
  const r = await resolveEvent(db, choice, calendar);
  if (!r) return {};
  if (r.trigger === 'AUTO') return { outcome: r.outcome };
  return { outcome: r.outcome, day: await advanceDay(db, r.trigger === 'OUTING' ? 'OUTING' : r.trigger) };
}
