/** T18-03: today's recommendation — the order of docs/02 §17.1, determinism, the previews. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { actionPreview, affinityToNext, firstHourStep, talkIsShort, talkPreview, todayRecommendation, type FirstHourStep, type RecommendConfig, type RecommendPartner, type RecommendState } from '../src/stage/recommend.ts';

const cfg: RecommendConfig = {
  levels: [20, 50, 100, 170],
  affinity: { S: 2, M: 4, L: 8 },
  topicCosts: { TALK: 1, COACHING: 1, OUTING: 2, VENUE: 3 },
  talkBase: 2,
  shortTalkFactor: 0.5,
  coachingBase: 1,
  outing: 'M',
  nearLevelUp: 8,
  restFatigue: 60,
};
const eva: RecommendPartner = { playerId: 'P1', name: 'エヴァ', points: 45, level: 2, main: true };
const far: RecommendPartner = { playerId: 'P2', name: 'ナオミ', points: 21, level: 2, main: true };
const base: RecommendState = { actionSlot: true, partners: [], topics: { held: 3, cardsLeft: 10 } };

describe('todayRecommendation (T18-03, docs/02 §17.1)', () => {
  it('the order: event, promise, invite, press, watch, game prep, talk, outing, study, rest, next', () => {
    const all: RecommendState = {
      ...base,
      event: true,
      promise: { id: 7, playerId: 'P3', name: 'ミオ' },
      invite: { venue: 'sauna', playerId: 'P4', name: 'ニコ' },
      press: true,
      game: { days: 0, watchable: true },
      stage: eva,
      partners: [eva],
      fatigue: 90,
    };
    const order: string[] = [];
    let s: RecommendState = all;
    const drop: ((x: RecommendState) => RecommendState)[] = [
      (x) => ({ ...x, event: false }),
      (x) => {
        const { promise: _p, ...rest } = x;
        return rest;
      },
      (x) => {
        const { invite: _i, ...rest } = x;
        return rest;
      },
      (x) => ({ ...x, press: false }),
      (x) => ({ ...x, game: { days: 1, watchable: false } }),
      (x) => {
        const { game: _g, ...rest } = x;
        return rest;
      },
      (x) => {
        const { stage: _s, ...rest } = x;
        return rest;
      },
      (x) => ({ ...x, partners: [], topics: { held: 0, cardsLeft: 5 } }),
      (x) => ({ ...x, topics: { held: 0, cardsLeft: 0 } }),
      (x) => ({ ...x, fatigue: 10 }),
    ];
    order.push(todayRecommendation(s, cfg).kind);
    for (const d of drop) {
      s = d(s);
      order.push(todayRecommendation(s, cfg).kind);
    }
    assert.deepEqual(order, ['EVENT', 'PROMISE', 'INVITE', 'PRESS', 'WATCH', 'GAME_PREP', 'TALK', 'OUTING', 'STUDY', 'REST', 'NEXT']);
  });

  it('the same state gives the same recommendation, whatever the partners order', () => {
    const a = { ...eva, playerId: 'P9', points: 46 };
    const b = { ...eva, playerId: 'P5', points: 46 };
    const one = todayRecommendation({ ...base, partners: [a, b] }, cfg);
    const two = todayRecommendation({ ...base, partners: [b, a] }, cfg);
    assert.deepEqual(one, two);
    assert.equal(one.partner?.playerId, 'P5');
  });

  it('a main far from her level, an injured one, or not enough topics: no talk or outing', () => {
    assert.equal(todayRecommendation({ ...base, stage: far, partners: [far] }, cfg).kind, 'NEXT');
    assert.equal(todayRecommendation({ ...base, partners: [{ ...eva, away: true }] }, cfg).kind, 'NEXT');
    assert.equal(todayRecommendation({ ...base, partners: [{ ...eva, main: false }] }, cfg).kind, 'NEXT');
    // One topic: a talk yes, an outing no (it costs 2) — and study is not asked while a talk can be had.
    assert.equal(todayRecommendation({ ...base, topics: { held: 1, cardsLeft: 9 }, stage: eva }, cfg).kind, 'TALK');
    assert.equal(todayRecommendation({ ...base, topics: { held: 1, cardsLeft: 9 }, partners: [eva] }, cfg).kind, 'NEXT');
    // Minimal display: no character is recommended.
    assert.equal(todayRecommendation({ ...base, minimal: true, stage: eva, partners: [eva] }, cfg).kind, 'NEXT');
    // Without learning.db no topics are needed, and no study is asked.
    const { topics: _t, ...open } = base;
    assert.equal(todayRecommendation({ ...open, partners: [eva] }, cfg).kind, 'OUTING');
  });

  it("the preview is the action's own cost: the same topics the action spends, the talk small, the outing medium, the coaching a knack", () => {
    const talk = todayRecommendation({ ...base, stage: eva }, cfg);
    assert.deepEqual(talk.preview, actionPreview('TALK', cfg, true));
    assert.deepEqual(talk.preview, { topics: cfg.topicCosts.TALK, affinity: 'S' });
    const out = todayRecommendation({ ...base, partners: [eva] }, cfg);
    assert.deepEqual(out.preview, { topics: cfg.topicCosts.OUTING, affinity: 'M' });
    assert.deepEqual(actionPreview('COACHING', cfg, true), { topics: 1, knack: true });
    assert.deepEqual(actionPreview('TALK', cfg, false), { topics: 0, affinity: 'S' });
  });

  it('points to the next level; none past the last', () => {
    assert.equal(affinityToNext({ points: 45, level: 2 }, cfg.levels), 5);
    assert.equal(affinityToNext({ points: 0, level: 1 }, cfg.levels), 20);
    assert.equal(affinityToNext({ points: 200, level: 5 }, cfg.levels), Number.POSITIVE_INFINITY);
  });

  it('out of an action slot the next stop is recommended with its own reason', () => {
    assert.deepEqual(todayRecommendation({ ...base, actionSlot: false, fatigue: 99 }, cfg), { kind: 'NEXT', preview: { topics: 0 }, reason: 'NEXT' });
  });

  it('the short talk (T19-04): only when the topics are short and today’s is left; a talk on a topic first', () => {
    const one = { left: 1, perDay: 1 };
    assert.equal(talkIsShort(0, cfg, one), true);
    assert.equal(talkIsShort(1, cfg, one), false, 'a topic held: the talk on it');
    assert.equal(talkIsShort(0, cfg, { left: 0 }), false, 'used today');
    assert.equal(talkIsShort(undefined, cfg, one), false, 'no learning.db: no topics needed');
    assert.deepEqual(talkPreview(cfg, 0, one), { topics: 0, affinity: 'S', short: one });
    assert.deepEqual(talkPreview(cfg, 2, one), actionPreview('TALK', cfg, true));
    // Near her level with no topic: the short talk is recommended, with its own preview.
    const rec = todayRecommendation({ ...base, topics: { held: 0, cardsLeft: 0 }, shortTalk: one, stage: eva }, cfg);
    assert.equal(rec.kind, 'TALK');
    assert.deepEqual(rec.preview, talkPreview(cfg, 0, one));
    assert.notEqual(todayRecommendation({ ...base, topics: { held: 0, cardsLeft: 0 }, shortTalk: { left: 0, perDay: 1 }, stage: eva }, cfg).kind, 'TALK');
  });
});

describe('the first hour (T22-05, docs/02 §17.7)', () => {
  it('the step from the facts alone: prologue, talk, study, outing, game; no study without learning.db', () => {
    assert.equal(firstHourStep({ opening: false, talked: false, studied: false, outing: false }), 'PROLOGUE');
    assert.equal(firstHourStep({ opening: true, talked: false, studied: false, outing: false }), 'TALK');
    assert.equal(firstHourStep({ opening: true, talked: true, studied: false, outing: false }), 'STUDY');
    assert.equal(firstHourStep({ opening: true, talked: true, studied: true, outing: false }), 'OUTING');
    assert.equal(firstHourStep({ opening: true, talked: true, outing: false }), 'OUTING');
    assert.equal(firstHourStep({ opening: true, talked: true, studied: true, outing: true }), 'GAME');
  });
  it('each step leads the recommendation; near level-ups and rest wait', () => {
    const s: RecommendState = { ...base, stage: eva, partners: [far, eva], fatigue: 90 };
    const r = (firstHour: FirstHourStep, x: Partial<RecommendState> = {}) => todayRecommendation({ ...s, firstHour, ...x }, cfg);
    assert.deepEqual([r('TALK').kind, r('TALK').reason, r('TALK').partner?.name], ['TALK', 'FIRST_TALK', 'エヴァ']);
    // No topic and no short talk left: study first.
    assert.equal(r('TALK', { topics: { held: 0, cardsLeft: 10 } }).reason, 'FIRST_STUDY');
    assert.equal(r('STUDY').reason, 'FIRST_STUDY');
    // The outing with the main closest to the GM (points), here Eva.
    assert.deepEqual([r('OUTING').kind, r('OUTING').partner?.name], ['OUTING', 'エヴァ']);
    assert.equal(r('OUTING', { topics: { held: 1, cardsLeft: 5 } }).reason, 'FIRST_STUDY_OUTING');
    assert.deepEqual([r('GAME').kind, r('GAME').reason], ['NEXT', 'FIRST_GAME']);
    // The game day still comes first.
    assert.equal(r('GAME', { game: { days: 0, watchable: true } }).kind, 'WATCH');
    // An event plays first (the prologue).
    assert.equal(r('PROLOGUE', { event: true }).kind, 'EVENT');
  });
});
