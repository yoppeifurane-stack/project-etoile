/**
 * Messages while studying and promises (T15-04, docs/02 §10.12 の3): during a learning session a
 * main of the user's club (not on the practice squad; the learning partner weighs more) sends a
 * short French message with three replies, one of which fits (scored objectively). A right reply
 * gives affinity M, another a cute answer and S. A right reply to an invite makes a promise: an
 * outing or an intimate spot with her, without topics, before it expires.
 * @see docs/02_gdd.md §10.12 の3, docs/06_ui_ux.md §4.15
 */
import { pickEvent } from '@etoile/core';
import { hash64, parseSeed } from '@etoile/engine';
import { turnState, type SqlExecutor, type SqlStatement } from '@etoile/persistence';
import { addDays, dayNumber } from '@etoile/core';
import type { MessageAnswer, MessageView, PromiseView } from '../ipc/protocol.ts';
import { content } from './content.ts';
import { calendarData } from './day.ts';
import { addAffinity, castView, eventContext, eventSettings, fill } from './events.ts';
import { learningPartner } from './partner.ts';
import { venueViews } from './venues.ts';

const unit = (seed: bigint, ...parts: readonly (string | number)[]) => Number(hash64(seed, 'message', ...parts) % 1000000n) / 1000000;

/** The mains who may send one now: on the user's club and on the active roster, by id. */
async function senders(db: SqlExecutor): Promise<string[]> {
  const rows = await db.query(
    `SELECT c.player_id FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id
      WHERE c.role = 'MAIN' AND t.is_user = 1 AND p.status = 'ACTIVE' ORDER BY c.player_id`,
  );
  return rows.map((r) => `P${Number(r['player_id'])}`);
}

/**
 * The message `n` of this slot (the session's count, so that two in a slot differ), or none (the
 * character layer at its least, nobody to send one, no message open). Kept until answered.
 */
export async function drawMessage(db: SqlExecutor, n: number): Promise<MessageView | undefined> {
  const settings = await eventSettings(db);
  if (settings.display === 'MINIMAL') return undefined;
  const all = await senders(db);
  if (all.length === 0) return undefined;
  const cal = await calendarData(db);
  const seed = parseSeed((await turnState(db)).masterSeed);
  const partner = await learningPartner(db);
  const rel = content().relationship;
  // The learning partner weighs `partnerWeight`; the first drawn who has a message open sends it.
  const weight = (id: string) => (id === partner ? rel.messages.partnerWeight : 1);
  const order: string[] = [];
  const left = [...all];
  let k = 0;
  while (left.length) {
    const total = left.reduce((s, id) => s + weight(id), 0);
    let u = unit(seed, 'sender', cal.date, cal.slot, n, k++) * total;
    let i = 0;
    while (i < left.length - 1 && u >= weight(left[i]!)) u -= weight(left[i++]!);
    order.push(left.splice(i, 1)[0]!);
  }
  // An invite to an intimate spot only for one that is open, from one at its level (docs/02 §11.13).
  const open = new Set([...(await venueViews(db, 'FACILITY')), ...(await venueViews(db, 'OUTSIDE'))].filter((v) => !v.locked).map((v) => v.id));
  const venues = new Map(content().venues.venues.map((v) => [v.id as string, v]));
  for (const sender of order) {
    const ctx = { ...(await eventContext(db, cal, 'LEARNING', sender)), draw: n };
    const level = ctx.people.find((p) => p.playerId === sender)?.level ?? 1;
    const events = content().events.filter((e) => {
      const inv = e.message?.invite;
      return inv?.kind !== 'VENUE' || (open.has(inv.venue) && level >= (venues.get(inv.venue)?.minLevel ?? 6));
    });
    const pick = pickEvent(events, ctx, rel);
    if (!pick?.event.message) continue;
    await db.execBatch([
      {
        sql: 'INSERT INTO learning_messages (event_id, player_id, date, slot) VALUES (?, ?, ?, ?)',
        params: [pick.event.id, Number(sender.slice(1)), cal.date, cal.slot],
      },
    ]);
    const [r] = await db.query('SELECT MAX(message_id) AS id FROM learning_messages');
    return messageView(db, Number(r?.['id']));
  }
  return undefined;
}

/** A message as the learning screen shows it (the replies in a drawn order, each with its index). */
async function messageView(db: SqlExecutor, id: number): Promise<MessageView | undefined> {
  const [r] = await db.query('SELECT * FROM learning_messages WHERE message_id = ?', [id]);
  const e = r ? content().events.find((x) => x.id === String(r['event_id'])) : undefined;
  if (!r || !e?.message) return undefined;
  const cast = await castView(db, { A: `P${Number(r['player_id'])}` });
  const from = cast['A'];
  if (!from) return undefined;
  const seed = parseSeed((await turnState(db)).masterSeed);
  const replies = e.message.replies
    .map((x, index) => ({ index, text: fill(x.textFr, cast), key: unit(seed, 'order', id, index) }))
    .sort((a, b) => a.key - b.key)
    .map(({ index, text }) => ({ index, text }));
  return {
    id,
    from,
    text: fill(e.message.textFr, cast),
    replies,
    ...(e.message.invite ? { invite: true } : {}),
  };
}

/**
 * The reply (its index in the content's order): affinity M if it fits, else S and her cute answer;
 * an invite answered right makes a promise. Once only.
 */
export async function answerMessage(db: SqlExecutor, id: number, reply: number): Promise<MessageAnswer> {
  const [r] = await db.query('SELECT * FROM learning_messages WHERE message_id = ?', [id]);
  const e = r ? content().events.find((x) => x.id === String(r['event_id'])) : undefined;
  if (!r || !e?.message) throw new Error(`no message ${id}`);
  if (r['reply'] !== null && r['reply'] !== undefined) throw new Error(`message ${id} was answered`);
  const chosen = e.message.replies[reply];
  if (!chosen) throw new Error(`no reply ${reply}`);
  const rel = content().relationship;
  const right = chosen.right === true;
  const playerId = `P${Number(r['player_id'])}`;
  const cast = await castView(db, { A: playerId });
  const name = cast['A']?.name ?? '';
  const points = rel.affinity[right ? rel.messages.right : rel.messages.wrong];
  const a = await addAffinity(db, playerId, points);
  const cal = await calendarData(db);
  const statements: SqlStatement[] = [
    { sql: 'UPDATE learning_messages SET reply = ?, is_right = ? WHERE message_id = ?', params: [reply, right ? 1 : 0, id] },
  ];
  const inv = e.message.invite;
  if (right && inv)
    statements.push({
      sql: 'INSERT INTO promises (player_id, kind, target, made_date, expires) VALUES (?, ?, ?, ?, ?)',
      params: [Number(r['player_id']), inv.kind, inv.kind === 'OUTING' ? inv.spot : inv.venue, cal.date, addDays(cal.date, rel.messages.promiseDays)],
    });
  // Its flags (a message sets flags only, the lint says).
  for (const x of e.effects) if (x.type === 'FLAG') statements.push({ sql: 'INSERT OR IGNORE INTO story_flags (scope, flag) VALUES (?, ?)', params: [x.role ? `P${Number(r['player_id'])}` : 'GLOBAL', x.flag] });
  await db.execBatch(statements);
  const promise = right && inv ? (await promises(db)).at(-1) : undefined;
  return {
    right,
    translation: fill(e.message.textJa, cast),
    replyJa: fill(chosen.textJa, cast),
    rightText: fill(e.message.replies.find((x) => x.right)!.textFr, cast),
    reaction: fill(chosen.reactionJa, cast),
    lines: [{ kind: 'AFFINITY', name, points, level: a.level, levelUp: a.levelUp }],
    ...(promise ? { promise } : {}),
    // Her words for the pair word book (T15-07, learning.db on the UI side).
    ...(cast['A']?.key ? { pair: { key: cast['A'].key, speaker: name, line: fill(e.message.textFr, cast), title: e.titleJa, words: e.message.words } } : {}),
  };
}

/** The promises kept now (not used, not expired, she still on the club), the oldest first. */
export async function promises(db: SqlExecutor): Promise<PromiseView[]> {
  const cal = await calendarData(db);
  const rows = await db.query(
    `SELECT pr.* FROM promises pr JOIN players p ON p.player_id = pr.player_id JOIN teams t ON t.team_id = p.team_id
      WHERE pr.used_date IS NULL AND pr.expires >= ? AND t.is_user = 1 AND p.status = 'ACTIVE' ORDER BY pr.promise_id`,
    [cal.date],
  );
  const out: PromiseView[] = [];
  for (const r of rows) {
    const kind = String(r['kind']) as PromiseView['kind'];
    const target = String(r['target']);
    const name =
      kind === 'OUTING' ? content().dates.spots.find((x) => x.id === target)?.nameJa : content().venues.venues.find((x) => x.id === target)?.nameJa;
    const cast = await castView(db, { A: `P${Number(r['player_id'])}` });
    if (!name || !cast['A']) continue;
    const [hurt] = kind === 'OUTING' ? await db.query('SELECT 1 AS x FROM injuries WHERE player_id = ? AND resolved = 0 LIMIT 1', [Number(r['player_id'])]) : [];
    out.push({ id: Number(r['promise_id']), with: cast['A'], kind, target, targetName: name, daysLeft: dayNumber(String(r['expires'])) - dayNumber(cal.date), ...(hurt ? { hurt: true } : {}) });
  }
  return out;
}

/**
 * The promise for this outing or visit (refused when it is not kept now or is for another place or
 * another one); the statement that marks it kept.
 */
export async function keepPromise(db: SqlExecutor, id: number, kind: PromiseView['kind'], target: string, partner: string) {
  const p = (await promises(db)).find((x) => x.id === id);
  if (!p || p.kind !== kind || p.target !== target || p.with.playerId !== partner) throw new Error(`promise ${id} does not hold here`);
  const cal = await calendarData(db);
  return { sql: 'UPDATE promises SET used_date = ? WHERE promise_id = ?', params: [cal.date, id] };
}
