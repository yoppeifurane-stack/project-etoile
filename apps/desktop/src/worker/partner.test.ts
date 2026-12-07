/** The learning partner (T6-14, T12-07, docs/02 §10.8, §10.10): any main character, affinity once a game day when she plays here, her scenes flagged. */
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

describe('learning partner (T6-14, T12-07)', () => {
  it('any of the 16 mains; a session gives affinity once a day when she plays here, none when minimal; her own scenes bring back a word', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270303', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    let p = ((await runJob({ kind: 'partner', character: null }, db)) as { data: PartnerData }).data;
    expect(p.partner).toBeUndefined();
    // Every main character can be named, French speaker or not (T12-07).
    expect(p.choices.map((c) => c.key).sort()).toEqual(content().characters.filter((c) => c.role === 'MAIN').map((c) => c.id).sort());
    expect(p.choices).toHaveLength(16);
    await expect(runJob({ kind: 'setLearningPartner', character: 'valeria' }, db)).rejects.toThrow();
    p = ((await runJob({ kind: 'setLearningPartner', character: 'sunny' }, db)) as { data: PartnerData }).data;
    expect(p.key).toBe('sunny');
    expect(p.bonusHere).toBe(true);
    const sunny = p.partner!.playerId;
    expect(sunny).toMatch(/^P\d+$/);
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
    expect((await eventView(db, daily, { A: sunny })).wordLine).toBe(true);
    // learning.db's choice is given again on opening the screen; another save follows it.
    p = ((await runJob({ kind: 'partner', character: 'eva' }, db)) as { data: PartnerData }).data;
    expect(p.key).toBe('eva');
    // Every event with a unique character in A has her word line since T15-07, partner or not.
    const v = await eventView(db, daily, { A: sunny });
    expect(v.wordLine).toBe(true);
    expect(v.cast['A']?.key).toBe('sunny');
  });

  it('a partner not playing in this save: her portrait from her looks, no affinity', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270304', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    // As if a save from before she came (T7-25): her character row is not there.
    await db.execBatch([{ sql: "DELETE FROM characters WHERE content_key = 'sunny'" }]);
    const p = ((await runJob({ kind: 'partner', character: 'sunny' }, db)) as { data: PartnerData }).data;
    expect(p.partner?.playerId).toBe('');
    expect(p.partner?.name).toBe('サニー');
    expect(p.bonusHere).toBe(false);
    expect(p.choices.find((c) => c.key === 'sunny')?.here).toBe(false);
    expect(((await runJob({ kind: 'partnerSession' }, db)) as { data: Session }).data.outcome).toBeUndefined();
  });

  it('a partner named in this save before T12-07 is offered to move into learning.db', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270305', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const [sophie] = await db.query("SELECT player_id FROM characters WHERE content_key = 'sophie'");
    await db.execBatch([{ sql: "INSERT INTO game_settings (key, value) VALUES ('learningPartner', ?)", params: [`P${String(sophie!['player_id'])}`] }]);
    const p = ((await runJob({ kind: 'partner', character: null }, db)) as { data: PartnerData }).data;
    expect(p.legacy).toBe('sophie');
  });
});
