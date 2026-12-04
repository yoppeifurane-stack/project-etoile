/** The learning partner (T6-14, docs/02 §10.8): French speakers only, affinity once a game day, her scenes flagged. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import { eventView } from './events.ts';
import { content } from './content.ts';
import type { PartnerData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });
type Session = { data: PartnerData; outcome?: { lines: readonly { points: number }[] } };

describe('learning partner (T6-14)', () => {
  it('names a French speaker; a session gives affinity once a day, none when minimal; her own scenes bring back a word', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270303', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    let p = ((await runJob({ kind: 'partner' }, db)) as { data: PartnerData }).data;
    expect(p.partner).toBeUndefined();
    expect(p.choices.length).toBeGreaterThan(0);
    // An English speaker cannot be named.
    const [en] = await db.query(
      `SELECT p.player_id FROM players p JOIN teams t ON t.team_id = p.team_id AND t.is_user = 1 LEFT JOIN characters c ON c.player_id = p.player_id
        WHERE p.region = 'US' AND c.player_id IS NULL AND p.status = 'ACTIVE' LIMIT 1`,
    );
    await expect(runJob({ kind: 'setLearningPartner', player: `P${String(en!['player_id'])}` }, db)).rejects.toThrow();
    const pick = p.choices[0]!;
    p = ((await runJob({ kind: 'setLearningPartner', player: pick.playerId }, db)) as { data: PartnerData }).data;
    expect(p.partner?.playerId).toBe(pick.playerId);
    const first = ((await runJob({ kind: 'partnerSession' }, db)) as { data: Session }).data;
    expect(first.outcome?.lines[0]?.points).toBe(content().relationship.partner.points);
    expect(first.data.givenToday).toBe(true);
    const again = ((await runJob({ kind: 'partnerSession' }, db)) as { data: Session }).data;
    expect(again.outcome).toBeUndefined();
    // The next day, with the character layer at its least: nothing.
    await runJob({ kind: 'advanceDay' }, db);
    await runJob({ kind: 'advanceDay' }, db);
    await runJob({ kind: 'setSetting', key: 'display', value: 'MINIMAL' }, db);
    expect(((await runJob({ kind: 'partnerSession' }, db)) as { data: Session }).data.outcome).toBeUndefined();
    await runJob({ kind: 'setSetting', key: 'display', value: 'FULL' }, db);
    expect(((await runJob({ kind: 'partnerSession' }, db)) as { data: Session }).data.outcome).toBeDefined();
    const daily = content().events.find((e) => e.kind === 'DAILY')!;
    expect((await eventView(db, daily, { A: pick.playerId })).partnerWord).toBe(true);
    const other = p.choices[1]?.playerId ?? 'P1';
    expect((await eventView(db, daily, { A: other })).partnerWord).toBeUndefined();
  });
});
