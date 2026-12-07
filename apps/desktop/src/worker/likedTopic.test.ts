/** A topic of a genre she likes (T15-08, docs/02 §10.12 の6): 「話が合う」 first, her affinity a size larger. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from './jobs.ts';
import { content } from './content.ts';
import type { ActionData, DayData, StageData } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

describe('a liked topic (T15-08)', () => {
  it("talks on her liked genre: her line first and a size larger; another genre: as before", { timeout: 240_000 }, async () => {
    const db = browserSaveStore(await sqlJs).executor;
    await runJob({ kind: 'newGame', masterSeed: '20270311', difficulty: 'NORMAL', now: '2027-03-01T10:00:00Z', start: 'O1' }, db);
    const likes = ((await runJob({ kind: 'topicLikes' }, db)) as { data: { likes: Record<string, readonly string[]> } }).data.likes;
    expect(Object.keys(likes).length).toBeGreaterThan(0);
    const rel = content().relationship;
    const lines = new Set(rel.liked.lines);
    let likedPlain = 0;
    let likedEvents = 0;
    let other = 0;
    for (let i = 0; i < 60 && (likedPlain === 0 || likedEvents === 0 || other === 0); i++) {
      const s = ((await runJob({ kind: 'stage' }, db)) as { data: StageData }).data;
      if (s.event) {
        await runJob({ kind: 'chooseEvent', ...(s.event.choices[0] ? { choice: s.event.choices[0].id } : {}) }, db);
        continue;
      }
      const who = s.character?.playerId;
      if (!s.calendar.actionSlot || !who || !likes[who]) {
        ((await runJob({ kind: 'advanceDay' }, db)) as { data: DayData }).data;
        continue;
      }
      const liked = i % 2 === 0;
      const genre = liked ? likes[who]![0]! : ['food', 'city', 'sport', 'feeling', 'season', 'art', 'nature', 'life', 'work', 'fashion'].find((g) => !likes[who]!.includes(g))!;
      const r = ((await runJob({ kind: 'stageAction', action: 'TALK', partner: who, genre }, db)) as { data: ActionData }).data;
      if (r.event) {
        expect(Boolean(r.event.liked)).toBe(liked);
        expect(lines.has(r.event.scenes[0]!.text)).toBe(liked);
        const choice = r.event.choices.find((c) => c.effects?.some((x) => x.type === 'AFFINITY'));
        await runJob({ kind: 'chooseEvent', ...(choice ? { choice: choice.id } : r.event.choices[0] ? { choice: r.event.choices[0].id } : {}) }, db);
        if (liked) likedEvents++;
        else other++;
      } else {
        expect(lines.has(r.outcome!.reply[0]?.text ?? '')).toBe(liked);
        expect(r.outcome!.lines[0]?.points).toBe(liked ? rel.affinity.M : rel.talkBase);
        if (liked) likedPlain++;
        else other++;
      }
    }
    expect(likedPlain + likedEvents).toBeGreaterThan(0);
    expect(other).toBeGreaterThan(0);
  });
});
