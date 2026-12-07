/** Messages while studying and promises (T15-04, docs/02 §10.12 の3). */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import type { ActionData, MessageAnswer, MessageView, StageData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

describe('messages and promises (T15-04)', () => {
  it('a main sends one; a reply that fits gives M, another S; a right invite makes a promise kept without asking', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    const job = async <T>(j: Parameters<typeof runJob>[0]) => ((await runJob(j, db)) as unknown as { data: T }).data;
    await job({ kind: 'newGame', masterSeed: '20270301', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' });
    await job<StageData>({ kind: 'stage' }).then(async (x) => x.event && job<ActionData>({ kind: 'chooseEvent' }));
    const mains = (
      await db.query("SELECT c.player_id FROM characters c JOIN players p ON p.player_id = c.player_id JOIN teams t ON t.team_id = p.team_id AND t.is_user = 1 WHERE c.role = 'MAIN' AND p.status = 'ACTIVE' ORDER BY c.player_id")
    ).map((r) => `P${Number(r['player_id'])}`);

    // A message comes from a main of the club; its replies are three, each with its index.
    let m: MessageView | null = null;
    for (let n = 0; n < 6 && !m; n++) m = await job<MessageView | null>({ kind: 'drawMessage', n });
    expect(m).toBeTruthy();
    expect(mains).toContain(m!.from.playerId);
    expect(m!.replies.map((r) => r.index).sort()).toEqual([0, 1, 2]);
    const [row] = await db.query('SELECT event_id FROM learning_messages WHERE message_id = ?', [m!.id]);
    expect(row).toBeTruthy();

    // The reply that fits: M (4 points); answered once only.
    const right = await import('./content.ts').then((c) => c.content().events.find((e) => e.id === String(row!['event_id']))!.message!.replies.findIndex((r) => r.right));
    const a = await job<MessageAnswer>({ kind: 'answerMessage', id: m!.id, reply: right });
    expect(a.right).toBe(true);
    expect(a.translation).toBeTruthy();
    expect(a.lines[0]?.points).toBe(4);
    // Her words go to the pair word book (T15-07): her key, the message, its title, the lemmas.
    expect(a.pair?.key).toMatch(/^[a-z_]+$/);
    expect(a.pair?.words.length).toBeGreaterThanOrEqual(2);
    expect(a.pair?.line).toBe(m!.text);
    await expect(job({ kind: 'answerMessage', id: m!.id, reply: right })).rejects.toThrow();

    // An invite: a wrong reply gives S and no promise; the right one makes a promise.
    const send = async () => {
      await db.execBatch([{ sql: "INSERT INTO learning_messages (event_id, player_id, date, slot) VALUES ('msg_generic_invite_cafe', ?, '2027-03-01', 'DAY')", params: [Number(mains[0]!.slice(1))] }]);
      const [r] = await db.query('SELECT MAX(message_id) AS id FROM learning_messages');
      return Number(r!['id']);
    };
    const wrong = await job<MessageAnswer>({ kind: 'answerMessage', id: await send(), reply: 1 });
    expect(wrong.right).toBe(false);
    expect(wrong.reaction).toBeTruthy();
    expect(wrong.lines[0]?.points).toBe(2);
    expect(wrong.promise).toBeUndefined();
    const yes = await job<MessageAnswer>({ kind: 'answerMessage', id: await send(), reply: 0 });
    expect(yes.promise).toMatchObject({ kind: 'OUTING', target: 'cafe', daysLeft: 14 });
    expect(yes.promise!.with.playerId).toBe(mains[0]);

    // On the home; kept in an action slot with an outing there with her (never refused).
    let s = await job<StageData>({ kind: 'stage' });
    expect(s.promises?.map((p) => p.id)).toEqual([yes.promise!.id]);
    for (let i = 0; i < 20 && !s.calendar.actionSlot; i++) {
      await job({ kind: 'advanceDay', action: 'REST' });
      s = await job<StageData>({ kind: 'stage' });
      if (s.event) await job<ActionData>({ kind: 'chooseEvent' });
    }
    expect(s.calendar.actionSlot).toBe(true);
    await expect(job({ kind: 'stageAction', action: 'OUTING', partner: mains[0]!, spot: 'cinema', promise: yes.promise!.id })).rejects.toThrow();
    await expect(job({ kind: 'stageAction', action: 'OUTING', partner: mains[1]!, spot: 'cafe', promise: yes.promise!.id })).rejects.toThrow();
    const out = await job<ActionData>({ kind: 'stageAction', action: 'OUTING', partner: mains[0]!, spot: 'cafe', promise: yes.promise!.id });
    expect(out.outcome?.refused ?? false).toBe(false);
    if (out.event) await job<ActionData>({ kind: 'chooseEvent' });
    s = await job<StageData>({ kind: 'stage' });
    expect(s.promises).toBeUndefined();

    // A promise expires after its days.
    await db.execBatch([{ sql: "INSERT INTO promises (player_id, kind, target, made_date, expires) VALUES (?, 'OUTING', 'cafe', '2027-01-01', '2027-01-15')", params: [Number(mains[0]!.slice(1))] }]);
    s = await job<StageData>({ kind: 'stage' });
    expect(s.promises).toBeUndefined();
  });
});
