/**
 * 「今日の鍵」 and the night before a game (T20-01, docs/02 §17.4): three cards, a card's plan for this
 * game only (the saved plan back after it), the engine the same for the same plan; her line the
 * night before names the opponent.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { eveLinesFor } from '@etoile/core';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { content } from './content.ts';
import { runJob } from './jobs.ts';
import type { JobResult, StageData, WorkerJob } from '../ipc/protocol.ts';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
const sqlJs = initSqlJs({ locateFile: (f: string) => join(dist, f) });

async function newGame() {
  const db = browserSaveStore(await sqlJs).executor;
  await runJob({ kind: 'newGame', masterSeed: '20270301', difficulty: 'VETERAN', now: '2027-03-01T10:00:00Z' }, db);
  const run = <K extends WorkerJob['kind']>(job: Extract<WorkerJob, { kind: K }>) => runJob(job, db) as Promise<Extract<JobResult, { kind: K }>>;
  return { db, run };
}

describe('「今日の鍵」 (T20-01)', () => {
  it('three cards: the coach’s first, two named keys; whole numbers; the opponent’s tendency and our strength', { timeout: 120_000 }, async () => {
    const { run } = await newGame();
    const k = (await run({ kind: 'matchKeys' })).data;
    expect(k.cards).toHaveLength(3);
    expect(k.cards[0]!.id).toBe('COACH');
    expect(new Set(k.cards.map((c) => c.lean)).size).toBe(3);
    for (const c of k.cards) {
      expect(Number.isInteger(c.runPct)).toBe(true);
      expect(Number.isInteger(c.blitzPct)).toBe(true);
    }
    expect(Number.isInteger(k.tendency.runPct)).toBe(true);
    expect(['RUN', 'PASS', 'DEFENSE']).toContain(k.strength);
    expect(k.chosen).toBeUndefined();
    // The same save gives the same cards.
    expect((await run({ kind: 'matchKeys' })).data).toEqual(k);
  });

  it('a card’s plan plays this game only; the saved plan is back after it; the same plan plays the same game', { timeout: 240_000 }, async () => {
    const a = await newGame();
    const before = (await a.run({ kind: 'gameplan' })).data.plan;
    const cards = (await a.run({ kind: 'matchKeys' })).data.cards;
    const key = cards.find((c) => c.id === 'DEFENSE_STOP') ?? cards[2]!;
    await a.run({ kind: 'chooseMatchKey', key: key.id });
    expect((await a.run({ kind: 'matchKeys' })).data.chosen).toBe(key.id);
    // The game plan screen still shows the GM's own plan.
    expect((await a.run({ kind: 'gameplan' })).data.plan).toEqual(before);
    const first = (await a.run({ kind: 'matchStart' })).data;
    const def = content().gameplanKeys.keys.find((x) => x.id === key.id)!;
    for (const [k, v] of Object.entries(def.defense)) expect((first.halftime.plan.defensePlan as unknown as Record<string, unknown>)[k]).toEqual(v);
    const end = (await a.run({ kind: 'matchFinish' })).data;
    expect((await a.run({ kind: 'gameplan' })).data.plan).toEqual(before);

    // The same plan saved as the GM's own plan: the same game, play by play.
    const b = await newGame();
    await b.run({ kind: 'saveGameplan', plan: { ...before, plan: first.halftime.plan.plan, defensePlan: first.halftime.plan.defensePlan }, forOpponent: false });
    const same = (await b.run({ kind: 'matchStart' })).data;
    expect(same.plays.map((p) => p.result)).toEqual(first.plays.map((p) => p.result));
    expect((await b.run({ kind: 'matchFinish' })).data.final).toEqual(end.final);

    // Without a card: the plan as it is (no choice saved, none applied).
    const c = await newGame();
    await c.run({ kind: 'chooseMatchKey', key: key.id });
    await c.run({ kind: 'chooseMatchKey', key: null });
    expect((await c.run({ kind: 'matchKeys' })).data.chosen).toBeUndefined();
    expect((await c.run({ kind: 'matchStart' })).data.halftime.plan.defensePlan).toEqual(before.defensePlan);
  });
});

describe('the night before a game (T20-01)', () => {
  it('her line names the opponent: one of her eve lines, filled', { timeout: 240_000 }, async () => {
    const { db, run } = await newGame();
    await db.execBatch([{ sql: "INSERT INTO story_flags (scope, flag, value) VALUES ('GLOBAL', 'first_talk', 1)", params: [] }]);
    let s = (await run({ kind: 'stage' })).data as StageData;
    for (let i = 0; i < 8 && !s.calendar.turnCode.startsWith('R'); i++) {
      await run({ kind: 'advanceTurn', auto: true });
      s = (await run({ kind: 'stage' })).data as StageData;
    }
    for (let i = 0; i < 40 && !(s.calendar.kind === 'TRAVEL' && s.calendar.slot === 'NIGHT'); i++) {
      await run({ kind: 'advanceDay' });
      s = (await run({ kind: 'stage' })).data as StageData;
    }
    expect(s.calendar.kind).toBe('TRAVEL');
    expect(s.character?.line).toBeDefined();
    const [o] = await db.query('SELECT nickname FROM teams WHERE abbr = ?', [s.calendar.game!.opponent]);
    const def = content().characters.find((x) => x.id === s.character!.id)!;
    const [rel] = await db.query("SELECT COALESCE(r.level, 1) AS level FROM players p LEFT JOIN relationships r ON r.player_id = p.player_id WHERE p.player_id = ?", [Number(s.character!.playerId.slice(1))]);
    const lines = eveLinesFor(content().matchdayLines, { key: def.id, personality: def.personality ?? 'LEADER', level: Number(rel!['level']), dating: false, romance: s.settings.romance, fanService: s.settings.fanService }).map((l) => l.replaceAll('{opponent}', String(o!['nickname'])));
    expect(lines).toContain(s.character!.line);
  });
});
