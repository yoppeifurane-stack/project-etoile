/** Collab tickets' three cards in the worker (T12-08, docs/02 §10.11): the save's fan-service level caps the outfits. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import { content } from './content.ts';
import type { CollabCards, CollabSheetData } from './collab.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));

describe('collab cards (T12-08)', () => {
  it('three labelled cards from the ticket; no outfit above the save setting', { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) })).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270305', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1', settings: { fanService: 0, romance: 1, display: 'FULL' } }, db);
    const level = new Map(content().collab.costumes.costumes.map((c) => [c.key, c.level]));
    for (let i = 0; i < 20; i++) {
      const r = ((await runJob({ kind: 'collabCards', partner: 'sophie', seed: `ticket:${i}`, recent: [] }, db)) as { data: CollabCards }).data;
      expect(r.fanService).toBe(0);
      expect(r.cards).toHaveLength(3);
      for (const c of r.cards) {
        expect(level.get(c.costume)).toBe(0);
        expect(c.partnerName).toBe('ソフィー');
        expect(c.sceneTitle).not.toBe(c.scene);
        // T12-15: both faces for the card's pictures.
        expect(r.faces?.[c.partner]?.portrait.seed).toBeTypeOf('number');
        expect(r.faces?.[c.guest]?.portrait.seed).toBeTypeOf('number');
      }
    }
    const a = ((await runJob({ kind: 'collabCards', partner: 'sophie', seed: 'ticket:1', recent: [] }, db)) as { data: CollabCards }).data;
    const b = ((await runJob({ kind: 'collabCards', partner: 'sophie', seed: 'ticket:1', recent: [] }, db)) as { data: CollabCards }).data;
    expect(b).toEqual(a);
    // The sheet (T12-09): the labels only (no English prompt since T16-02, T22-07).
    const sheet = ((await runJob({ kind: 'collabSheet', partner: 'sophie', guest: 'eva', scene: 'CAFE_STUDY', costume: 'CASUAL', pose: 'SELFIE', framing: 'MEDIUM', rarity: 'SR', fanService: 0 }, db)) as { data: CollabSheetData }).data;
    expect(sheet.card.sceneTitle).toBe('カフェで単語帳');
    expect(sheet.card.guestName).toBe('エヴァ');
    expect(Object.keys(sheet)).toEqual(['card']);
  });
});
