import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EventSchema, RelationshipSchema, type EventDef } from '@etoile/content';
import { affinityLevel, eventCast, eventDeltas, eventOpen, largerPoints, letterDeltas, likedEffects, pickEvent, refuses, storyBehindWeight, storyChaptersSeen, storyReady, type EventContext } from '../src/index.ts';

const rel = RelationshipSchema.parse({
  version: 't',
  levels: [20, 50, 100, 170],
  affinity: { S: 2, M: 4, L: 8 },
  talkBase: 2,
  shortTalk: { perDay: 1, affinityFactor: 0.5 },
  recommend: { nearLevelUp: 8, restFatigue: 60 },
  coachingBase: 1,
  morale: { S: 2, M: 4, L: 8 },
  autoChance: { season: 1, offseason: 1, gameNight: 1 },
  actionEventChance: 1,
  lead: { character: 'eva', stageWeight: 1.5, openingEvent: 'eva_opening' },
  storyStageWeight: 5,
  minimalKinds: ['PRACTICE', 'MATCH', 'SEASON'],
  defaults: { fanService: 1, romance: 1 },
  partner: { points: 1, lines: { GREET: ['g'], DONE: ['d'], EXAMPLE: ['e'], EVENT: ['v'] } },
  topicCosts: { TALK: 1, COACHING: 1, OUTING: 2, VENUE: 3 },
  letters: { answers: 3, max: 3, moraleFactor: 0.5 },
  liked: { lines: ['x'] },
  messages: { right: 'M', wrong: 'S', promiseDays: 14, partnerWeight: 2 },
});
const ev = (o: Record<string, unknown>): EventDef => EventSchema.parse({ kind: 'DAILY', trigger: 'TALK', titleJa: 't', scenes: [{ speaker: 'A', textJa: 'x' }], ...o });
const ctx = (o: Partial<EventContext> = {}): EventContext => ({
  seed: 7n,
  date: '2027-10-05',
  slot: 'NIGHT',
  dayKind: 'OFF',
  phase: 'REGULAR',
  location: 'cafe',
  weather: 'clear',
  trigger: 'TALK',
  partner: 'P1',
  settings: { fanService: 1, romance: 1 },
  people: [
    { playerId: 'P1', char: 'sophie', position: 'WR', personality: 'COOL', age: 23, level: 2, birthday: '04-14', home: true },
    { playerId: 'P2', char: 'eva', position: 'QB', personality: 'HARDWORKER', age: 24, level: 1, birthday: '10-05', home: true },
    { playerId: 'P3', position: 'WR', personality: 'FIERY', age: 26, level: 1, home: true },
    { playerId: 'P9', char: 'valeria', position: 'OLB', personality: 'FIERY', age: 23, level: 1, home: false },
  ],
  flags: new Set(),
  seen: new Map(),
  ...o,
});

describe('the event engine (T6-09, docs/02 §11.8)', () => {
  it('opens by the day, the settings, what was read and the cooldown', () => {
    const e = ev({ id: 'a', cast: [{ role: 'A', char: 'sophie' }], when: { slots: ['NIGHT'], months: [10] } });
    assert.equal(eventOpen(e, ctx()), true);
    assert.equal(eventOpen(e, ctx({ slot: 'DAY' })), false);
    assert.equal(eventOpen(e, ctx({ trigger: 'AUTO' })), false);
    assert.equal(eventOpen(ev({ id: 'f', fanService: 2, cast: [{ role: 'A', char: 'sophie' }] }), ctx()), false);
    assert.equal(eventOpen(e, ctx({ seen: new Map([['a', { count: 1, last: '2027-10-01' }]]) })), false);
    // The last match's result (T6-19): none before the first match.
    const w = ev({ id: 'w', cast: [{ role: 'A', char: 'sophie' }], when: { result: ['W', 'T'] } });
    assert.equal(eventOpen(w, ctx()), false);
    assert.equal(eventOpen(w, ctx({ result: 'W' })), true);
    assert.equal(eventOpen(w, ctx({ result: 'L' })), false);
    const r = ev({ id: 'r', repeatable: true, cooldownDays: 7, cast: [{ role: 'A', char: 'sophie' }] });
    assert.equal(eventOpen(r, ctx({ seen: new Map([['r', { count: 1, last: '2027-10-01' }]]) })), false);
    assert.equal(eventOpen(r, ctx({ seen: new Map([['r', { count: 1, last: '2027-09-28' }]]) })), true);
    assert.equal(eventOpen(ev({ id: 'b', requires: { after: ['a'] } }), ctx()), false);
  });
  it('casts the partner as A, fixed characters on the club (rivals anywhere), the rest by the rules', () => {
    assert.deepEqual(eventCast(ev({ id: 'a', cast: [{ role: 'A', char: 'sophie' }] }), ctx()), { A: 'P1' });
    assert.equal(eventCast(ev({ id: 'a', cast: [{ role: 'A', char: 'eva' }] }), ctx()), undefined);
    assert.deepEqual(eventCast(ev({ id: 'w', cast: [{ role: 'A', where: { positions: ['WR'] } }, { role: 'B', where: { positions: ['WR'] } }] }), ctx()), { A: 'P1', B: 'P3' });
    assert.equal(eventCast(ev({ id: 'v', kind: 'DAILY', trigger: 'AUTO', cast: [{ role: 'A', char: 'valeria' }] }), ctx({ trigger: 'AUTO' })), undefined);
    assert.deepEqual(eventCast(ev({ id: 'v', kind: 'RIVAL', trigger: 'AUTO', cast: [{ role: 'A', char: 'valeria' }] }), ctx({ trigger: 'AUTO' })), { A: 'P9' });
    assert.equal(eventCast(ev({ id: 'l', cast: [{ role: 'A', char: 'sophie' }], requires: { level: { A: 3 } } }), ctx()), undefined);
    const bday = ev({ id: 'bd', trigger: 'AUTO', cast: [{ role: 'A', where: { unique: true } }], when: { birthdayOf: 'A' } });
    assert.deepEqual(eventCast(bday, ctx({ trigger: 'AUTO' })), { A: 'P2' });
    assert.equal(eventCast(ev({ id: 'fl', cast: [{ role: 'A', char: 'sophie' }], requires: { flags: ['met'] } }), ctx()), undefined);
    assert.deepEqual(eventCast(ev({ id: 'fl', cast: [{ role: 'A', char: 'sophie' }], requires: { flags: ['met'] } }), ctx({ flags: new Set(['P1:met']) })), { A: 'P1' });
  });
  it('a story chapter ready for a talk with her (the stage favours her, T7-16)', () => {
    const ch = (id: string, o: Record<string, unknown> = {}) => ev({ id, kind: 'STORY', weight: 8, cast: [{ role: 'A', char: 'sophie' }], ...o });
    const one = ch('s1');
    const two = ch('s2', { requires: { after: ['s1'], level: { A: 3 } } });
    assert.equal(storyReady([one, two], ctx({ trigger: 'AUTO' }), 'P1'), true, 'read as a talk whatever the slot');
    assert.equal(storyReady([one, two], ctx(), 'P2'), false, 'not her story');
    const read = ctx({ seen: new Map([['s1', { count: 1, last: '2027-10-01' }]]) });
    assert.equal(storyReady([one, two], read, 'P1'), false, 'the next one needs Lv3');
    assert.equal(storyReady([one, ev({ id: 'd', cast: [{ role: 'A', char: 'sophie' }] })], read, 'P1'), false, 'a daily is no story');
  });
  it('the chapters seen by character, and a main behind the mean weighs more on the stage (T19-06)', () => {
    const ch = (id: string, who: string) => ev({ id, kind: 'STORY', weight: 8, cast: [{ role: 'A', char: who }] });
    const all = [ch('a1', 'ann'), ch('a2', 'ann'), ch('a3', 'ann'), ch('b1', 'bea'), ev({ id: 'd', cast: [{ role: 'A', char: 'bea' }] })];
    const seen = storyChaptersSeen(all, new Set(['a1', 'a2', 'a3', 'b1', 'd']));
    assert.deepEqual([...seen], [['ann', 3], ['bea', 1]], 'a daily is not a chapter');
    const cast = ['ann', 'bea', 'cat'];
    // Mean 4/3: cat (0) is 4/3 behind, bea (1) 1/3, ann over the mean.
    assert.equal(storyBehindWeight(seen, cast, 'ann', 0.6), 1);
    assert.ok(Math.abs(storyBehindWeight(seen, cast, 'bea', 0.6) - 1.2) < 1e-9);
    assert.ok(Math.abs(storyBehindWeight(seen, cast, 'cat', 0.6) - 1.8) < 1e-9);
    assert.equal(storyBehindWeight(seen, cast, 'cat', 0), 1, '0 turns it off');
  });
  it('the draw is weighted and repeatable for the same day; nothing when the chance says no', () => {
    const events = [ev({ id: 'x', weight: 1, cast: [{ role: 'A', char: 'sophie' }] }), ev({ id: 'y', weight: 3, cast: [{ role: 'A', char: 'sophie' }] })];
    const counts = new Map<string, number>();
    for (let d = 1; d <= 28; d++) {
      const c = ctx({ date: `2027-10-${String(d).padStart(2, '0')}` });
      const p = pickEvent(events, c, rel)!;
      assert.equal(pickEvent(events, c, rel)!.event.id, p.event.id);
      counts.set(p.event.id, (counts.get(p.event.id) ?? 0) + 1);
    }
    assert.ok((counts.get('y') ?? 0) > (counts.get('x') ?? 0));
    assert.equal(pickEvent(events, ctx(), { ...rel, actionEventChance: 0 }), undefined);
    // The night of a game has its own chance (T6-20).
    const auto = [ev({ id: 'g', trigger: 'AUTO', cast: [{ role: 'A', char: 'sophie' }] })];
    const night = ctx({ trigger: 'AUTO', dayKind: 'GAME', slot: 'NIGHT', phase: 'REGULAR' });
    assert.equal(pickEvent(auto, night, { ...rel, autoChance: { season: 1, offseason: 1, gameNight: 0 } }), undefined);
    assert.equal(pickEvent(auto, night, { ...rel, autoChance: { season: 0, offseason: 0, gameNight: 1 } })?.event.id, 'g');
  });
  it('levels, her own refusal and the effects', () => {
    assert.deepEqual([0, 19, 20, 99, 100, 170, 999].map((p) => affinityLevel(p, rel)), [1, 1, 2, 3, 4, 5, 5]);
    const choice = { id: 'c', textJa: 't', intimate: true, acceptLevel: 3, effects: [], reply: [], refusal: [{ speaker: 'A' as const, textJa: 'まだ早いよ' }] };
    assert.equal(refuses(choice, 2), true);
    assert.equal(refuses(choice, 3), false);
    const d = eventDeltas(
      [
        { type: 'AFFINITY', role: 'A', size: 'M' },
        { type: 'AFFINITY', role: 'A', size: 'S' },
        { type: 'MORALE', size: 'L' },
        { type: 'FLAG', flag: 'met', role: 'A' },
        { type: 'FLAG', flag: 'season_started' },
      ],
      { A: 'P1' },
      rel,
    );
    assert.equal(d.affinity.get('P1'), 6);
    assert.equal(d.morale.get('TEAM'), 8);
    assert.deepEqual(d.flags, ['P1:met', 'GLOBAL:season_started']);
  });
});

describe('an outing (T6-10, docs/02 §11.9)', async () => {
  const { readFileSync } = await import('node:fs');
  const { DatesSchema } = await import('@etoile/content');
  const { dateResult } = await import('../src/index.ts');
  const dates = DatesSchema.parse(JSON.parse(readFileSync(new URL('../../../content/dates.json', import.meta.url), 'utf8')));
  const run = (partner: Parameters<typeof dateResult>[0]['partner'], spot: string, n = 400) => {
    const out = { refused: 0, GREAT: 0, GOOD: 0, OK: 0, BAD: 0, score: 0 };
    for (let i = 0; i < n; i++) {
      const r = dateResult({ seed: BigInt(i + 1), date: '2027-04-03', slot: 'NIGHT', partner, spot }, dates);
      if (!r.accepted) out.refused++;
      else {
        out[r.reaction!]++;
        out.score += r.score;
      }
    }
    return out;
  };
  it('says no more at a low level and on a spot she dislikes', () => {
    const low = run({ playerId: 'P1', personality: 'COOL', level: 1, dislikes: ['amusement_park'] }, 'amusement_park');
    const high = run({ playerId: 'P1', personality: 'COOL', level: 5 }, 'cafe');
    assert.ok(low.refused > high.refused * 2, JSON.stringify({ low, high }));
    assert.ok(high.refused < 40);
  });
  it('enjoys a spot of her tastes and her likes more', () => {
    const fits = run({ playerId: 'P1', personality: 'COOL', level: 2, likes: ['cinema'] }, 'cinema');
    const not = run({ playerId: 'P1', personality: 'COOL', level: 2, dislikes: ['bowling'] }, 'bowling');
    assert.ok(fits.GREAT > not.GREAT && not.BAD > fits.BAD, JSON.stringify({ fits, not }));
  });
  it('an invite she made herself (a promise, T15-04) is never refused', () => {
    for (let i = 0; i < 200; i++) {
      const r = dateResult({ seed: BigInt(i + 1), date: '2027-04-03', slot: 'NIGHT', partner: { playerId: 'P1', personality: 'COOL', level: 1, dislikes: ['amusement_park'] }, spot: 'amusement_park', invited: true }, dates);
      assert.equal(r.accepted, true);
      assert.ok(r.reaction);
    }
  });
  it('is the same for the same day and the same seed', () => {
    const a = dateResult({ seed: 9n, date: '2027-04-03', slot: 'NIGHT', partner: { playerId: 'P2', personality: 'FIERY', level: 3 }, spot: 'gym' }, dates);
    assert.deepEqual(dateResult({ seed: 9n, date: '2027-04-03', slot: 'NIGHT', partner: { playerId: 'P2', personality: 'FIERY', level: 3 }, spot: 'gym' }, dates), a);
  });
});

describe('knacks (T6-11, docs/02 §11.10)', async () => {
  const { knackLevel, knackTarget, takesKnack, epiphanyCandidates } = await import('../src/index.ts');
  const { readFileSync, readdirSync } = await import('node:fs');
  const { AbilitySchema, AbilityGrowthSchema } = await import('@etoile/content');
  const dir = new URL('../../../content/abilities/', import.meta.url);
  const abilities = readdirSync(dir).flatMap((f) => {
    const j = JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as unknown;
    return (Array.isArray(j) ? j : [j]).map((x) => AbilitySchema.parse(x));
  });
  const g = AbilityGrowthSchema.parse(JSON.parse(readFileSync(new URL('../../../content/ability_growth.json', import.meta.url), 'utf8')));
  it('positive U/R/E abilities take knacks; the chosen one, else the nearest epiphany', () => {
    assert.ok(abilities.filter(takesKnack).every((a) => a.category === 'POSITIVE' && a.rarity !== 'LEGENDARY'));
    const cands = [
      { id: 'A1', chance: 0, level: 60, minLevel: 70 },
      { id: 'A2', chance: 0, level: 69, minLevel: 70 },
    ];
    const defs = [
      { ...abilities.find(takesKnack)!, id: 'A1' },
      { ...abilities.find(takesKnack)!, id: 'A2' },
    ];
    assert.equal(knackTarget(cands, defs), 'A2');
    assert.equal(knackTarget(cands, defs, 'A1'), 'A1');
    assert.equal(knackTarget(cands, defs, 'NOPE'), 'A2');
    assert.equal(knackTarget([], defs), undefined);
  });
  it('a knack multiplies the ability’s epiphany chance by 1 + perLevel × Lv', () => {
    const a = abilities.find((x) => takesKnack(x) && x.rarity === 'UNCOMMON')!;
    const attrs = Object.fromEntries(a.relatedAttrs.map((k) => [k, 99])) as never;
    const holder = { position: a.positions[0]!, age: 25, attrs, abilities: [] };
    const base = epiphanyCandidates(holder, { snapShare: 1, practiced: new Set() }, abilities, g).find((x) => x.id === a.id)!;
    const k = epiphanyCandidates(holder, { snapShare: 1, practiced: new Set(), knacks: new Map([[a.id, 4]]) }, abilities, g).find((x) => x.id === a.id)!;
    assert.ok(Math.abs(k.chance - base.chance * (1 + g.knack.perLevel * 4)) < 1e-12);
  });
  it('knack points make the level (T7-01): points / pointsPerLevel, at most maxLevel', () => {
    const per = g.knack.pointsPerLevel;
    assert.equal(knackLevel(per - 1, g), 0);
    assert.equal(knackLevel(per, g), 1);
    assert.equal(knackLevel(per * 3 + 1, g), 3);
    assert.equal(knackLevel(per * 99, g), g.knack.maxLevel);
  });
});

describe('the least character layer (T6-12, docs/02 §14.1)', () => {
  it('only the minimal kinds happen', () => {
    const daily = ev({ id: 'd', trigger: 'AUTO', cast: [{ role: 'A', where: {} }] });
    const practice = ev({ id: 'p', kind: 'PRACTICE', trigger: 'AUTO', cast: [{ role: 'A', where: {} }] });
    assert.equal(pickEvent([daily], ctx({ trigger: 'AUTO', minimal: true }), rel), undefined);
    assert.equal(pickEvent([daily, practice], ctx({ trigger: 'AUTO', minimal: true }), rel)?.event.id, 'p');
    assert.ok(pickEvent([daily], ctx({ trigger: 'AUTO' }), rel));
  });
});

describe('the short talk (T19-04, docs/02 §17.2)', () => {
  it('no story chapter and no route event; the dailies as they are', () => {
    const daily = ev({ id: 'd', cast: [{ role: 'A', where: {} }] });
    const story = ev({ id: 's', kind: 'STORY', cast: [{ role: 'A', where: {} }] });
    const route = ev({ id: 'r', romance: 1, cast: [{ role: 'A', where: {} }] });
    assert.equal(pickEvent([story, route], ctx({ short: true }), rel), undefined);
    assert.equal(pickEvent([daily, story, route], ctx({ short: true }), rel)?.event.id, 'd');
    assert.ok(pickEvent([story], ctx(), rel), 'a talk on a topic starts it');
  });
});

describe('costume effects (T6-15)', () => {
  it('an event outfit goes to the cast member', () => {
    const d = eventDeltas([{ type: 'COSTUME', role: 'A', outfit: 'EVENT_2' }], { A: 'P9' }, rel);
    assert.deepEqual(d.costumes, ['P9:EVENT_2']);
  });
});

describe('romance: confession, dating, anniversary (T7-17, docs/02 §11.5)', () => {
  const dating = (o: Partial<EventContext> = {}, d?: string) =>
    ctx({ settings: { fanService: 1, romance: 2, partners: 'MANY' }, people: ctx().people.map((p) => (p.playerId === 'P2' && d ? { ...p, dating: d } : p)), ...o });
  it('the lovers events cast only the one the GM dates; a confession only one who is not', () => {
    const lover = ev({ id: 'lv', romance: 2, trigger: 'AUTO', cast: [{ role: 'A', where: { unique: true } }], requires: { relation: { A: 'DATING' } } });
    assert.equal(eventCast(lover, dating({ trigger: 'AUTO' })), undefined);
    assert.deepEqual(eventCast(lover, dating({ trigger: 'AUTO' }, '2027-03-01')), { A: 'P2' });
    const conf = ev({ id: 'cf', romance: 2, cast: [{ role: 'A', char: 'eva' }], requires: { relation: { A: 'NOT_DATING' } } });
    assert.deepEqual(eventCast(conf, dating({ partner: 'P2' })), { A: 'P2' });
    assert.equal(eventCast(conf, dating({ partner: 'P2' }, '2027-03-01')), undefined);
  });
  it('one partner at most: no other confession while dating, the friendship version instead', () => {
    const open = ev({ id: 'o', romance: 2, cast: [{ role: 'A', char: 'sophie' }], requires: { dating: 'OPEN' } });
    const taken = ev({ id: 't', romance: 2, cast: [{ role: 'A', char: 'sophie' }], requires: { dating: 'TAKEN' } });
    assert.equal(eventOpen(open, dating({}, '2027-03-01')), true, 'several partners allowed');
    assert.equal(eventOpen(taken, dating({}, '2027-03-01')), false);
    const one = (d?: string) => dating({ settings: { fanService: 1, romance: 2, partners: 'ONE' } }, d);
    assert.equal(eventOpen(open, one()), true);
    assert.equal(eventOpen(taken, one()), false);
    assert.equal(eventOpen(open, one('2027-03-01')), false);
    assert.equal(eventOpen(taken, one('2027-03-01')), true);
  });
  it('the anniversary: the same day, a year or more later', () => {
    const a = ev({ id: 'an', romance: 2, trigger: 'AUTO', cast: [{ role: 'A', where: { unique: true } }], when: { anniversaryOf: 'A' }, requires: { relation: { A: 'DATING' } } });
    assert.equal(eventCast(a, dating({ trigger: 'AUTO' }, '2027-10-05')), undefined, 'not the day itself');
    assert.deepEqual(eventCast(a, dating({ trigger: 'AUTO' }, '2026-10-05')), { A: 'P2' });
    assert.equal(eventCast(a, dating({ trigger: 'AUTO' }, '2026-10-06')), undefined);
  });
  it('a DATING effect names the cast member', () => {
    assert.deepEqual(eventDeltas([{ type: 'DATING', role: 'A' }], { A: 'P2' }, rel).dating, ['P2']);
  });
});

describe('living together (ADR-029, docs/02 §11.5)', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { content } = await import('./support/content.ts');
  const events = content().events;
  const byId = (id: string) => events.find((e) => e.id === id)!;
  const invite = byId('eva_living_01');
  const eva = { playerId: 'P2', char: 'eva', position: 'QB', personality: 'HARDWORKER', age: 24, level: 5, birthday: '11-03', home: true, dating: '2028-04-01' };
  const sophie = { playerId: 'P1', char: 'sophie', position: 'WR', personality: 'COOL', age: 23, level: 4, birthday: '04-14', home: true };
  const night = (o: Partial<EventContext> = {}, people = [eva, sophie] as EventContext['people']) =>
    ctx({ trigger: 'AUTO', dayKind: 'OFF', slot: 'NIGHT', date: '2028-10-05', settings: { fanService: 3, romance: 2, partners: 'MANY' }, people, seen: new Map([['eva_lover_03', { count: 1, last: '2028-06-01' }]]), ...o });
  const can = (c: EventContext) => eventOpen(invite, c) && eventCast(invite, c) !== undefined;

  it('the invitation: dating, level 5, after eva_lover_03, Eva the only partner, not living yet', () => {
    assert.equal(can(night()), true);
    assert.equal(can(night({ settings: { fanService: 3, romance: 1, partners: 'MANY' } })), false, 'romance 2 only');
    assert.equal(can(night({ seen: new Map() })), false, 'after eva_lover_03');
    assert.equal(can(night({}, [{ ...eva, level: 4 }, sophie])), false, 'level 5');
    assert.equal(can(night({}, [{ ...eva, dating: undefined } as never, sophie])), false, 'dating');
    assert.equal(can(night({}, [eva, { ...sophie, dating: '2028-05-01' }])), false, 'another partner, even with several allowed');
    assert.equal(can(night({}, [eva, { ...sophie, dating: '2028-05-01', home: false }])), true, 'one who left the club does not count');
    assert.equal(can(night({}, [{ ...eva, living: '2028-09-01' }, sophie])), false, 'already living together');
  });
  it('accepting starts living together; not yet starts nothing and costs no affinity', () => {
    const yes = invite.choices.find((c) => c.effects.some((x) => x.type === 'LIVING_START'))!;
    const no = invite.choices.find((c) => c.decline)!;
    assert.deepEqual(eventDeltas(yes.effects, { A: 'P2' }, rel).living, ['P2']);
    const d = eventDeltas(no.effects, { A: 'P2' }, rel);
    assert.deepEqual(d.living, []);
    assert.ok([...d.affinity.values()].every((v) => v >= 0));
    assert.deepEqual(letterDeltas(yes.effects, { A: 'P2' }, rel).living, ['P2'], 'a letter keeps it');
  });
  it('after a refusal, once more after 60 days, and never a third time', () => {
    const once = (last: string, count: number, date: string) =>
      can(night({ date, seen: new Map([['eva_lover_03', { count: 1, last: '2028-06-01' }], ['eva_living_01', { count, last }]]) }));
    assert.equal(once('2028-10-05', 1, '2028-12-03'), false, '59 days');
    assert.equal(once('2028-10-05', 1, '2028-12-04'), true, '60 days');
    assert.equal(once('2028-12-04', 2, '2029-06-01'), false, 'asked twice');
  });
  it('while living together, other confessions become the friendship version, even with several partners', () => {
    const conf = byId('sophie_route_03');
    const friend = byId('sophie_route_03f');
    assert.equal(conf.requires.dating, 'OPEN');
    assert.equal(friend.requires.dating, 'TAKEN');
    const talk = (people: EventContext['people'], partners: 'ONE' | 'MANY') => ctx({ trigger: 'TALK', partner: 'P1', settings: { fanService: 3, romance: 2, partners }, people, seen: new Map(conf.requires.after.map((a) => [a, { count: 1, last: '2028-01-01' }])) });
    assert.equal(eventOpen(conf, talk([eva, sophie], 'MANY')), true, 'dating alone does not stop it with several allowed');
    assert.equal(eventOpen(friend, talk([eva, sophie], 'MANY')), false);
    const living = [{ ...eva, living: '2028-10-05' }, sophie];
    for (const p of ['MANY', 'ONE'] as const) {
      assert.equal(eventOpen(conf, talk(living, p)), false, p);
      assert.equal(eventOpen(friend, talk(living, p)), true, p);
    }
    assert.equal(eventOpen(conf, talk([{ ...eva, living: '2028-10-05', home: false }, sophie], 'MANY')), true, 'not when she left the club');
  });
  it('the living events need living together and dating; the nights before it do not happen after', () => {
    const living = events.filter((e) => e.requires.living['A'] === 'LIVING');
    assert.ok(living.length >= 4);
    const at = (people: EventContext['people']) => night({ seen: new Map([['eva_lover_03', { count: 1, last: '2028-06-01' }], ['eva_living_01', { count: 1, last: '2028-09-01' }]]) }, people);
    for (const e of living) {
      assert.equal(e.romance, 2, e.id);
      assert.equal(e.requires.relation['A'], 'DATING', e.id);
      assert.equal(eventCast(e, at([eva, sophie])), undefined, e.id);
      assert.deepEqual(eventCast(e, at([{ ...eva, living: '2028-09-01' }, sophie])), { A: 'P2' }, e.id);
    }
    assert.equal(eventCast(byId('eva_lover_04'), at([{ ...eva, living: '2028-09-01' }, sophie])), undefined, 'stay over: not once living together');
  });
  it('the lineup, contracts, trades and the match engine never read living (only the events)', () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (n.endsWith('.ts') && !/\.test\.tsx?$/.test(n)) files.push(p);
      }
    };
    const root = new URL('../../../', import.meta.url).pathname;
    for (const d of ['packages/engine/src', 'packages/core/src', 'apps/desktop/src/worker']) walk(join(root, d));
    const readers = files.filter((p) => /\bliving\b/.test(readFileSync(p, 'utf8'))).map((p) => p.slice(root.length)).sort();
    assert.deepEqual(readers, ['apps/desktop/src/worker/events.ts', 'packages/core/src/events/engine.ts']);
  });
});

describe('seasonal and playoff events (T7-23)', () => {
  const people = [
    { playerId: 'P1', char: 'sophie', position: 'WR', personality: 'COOL', age: 23, level: 3, home: true },
    { playerId: 'P2', char: 'eva', position: 'QB', personality: 'HARDWORKER', age: 24, level: 4, home: true },
    { playerId: 'P4', char: 'mio', position: 'CB', personality: 'COOL', age: 22, level: 4, home: true },
    { playerId: 'P3', position: 'WR', personality: 'FIERY', age: 26, level: 5, home: true },
  ];
  const near = ev({ id: 'near', trigger: 'AUTO', cast: [{ role: 'A', where: { unique: true, closest: true } }] });
  it('the closest: the highest affinity level, ties drawn among them only', () => {
    const got = new Set<string>();
    for (let d = 1; d <= 28; d++) got.add(eventCast(near, ctx({ trigger: 'AUTO', people, date: `2027-02-${String(d).padStart(2, '0')}` }))!['A']!);
    assert.deepEqual([...got].sort(), ['P2', 'P4']);
  });
  it('the closest: the partner first, whatever the level', () => {
    const withLover = people.map((p) => (p.playerId === 'P1' ? { ...p, dating: '2027-01-10' } : p));
    assert.deepEqual(eventCast(near, ctx({ trigger: 'AUTO', people: withLover })), { A: 'P1' });
    const flutter = ev({ id: 'fl', trigger: 'AUTO', cast: [{ role: 'A', where: { unique: true, closest: true } }], requires: { relation: { A: 'NOT_DATING' } } });
    assert.equal(eventCast(flutter, ctx({ trigger: 'AUTO', people: withLover })), undefined, 'no flutter with another one while the GM dates');
    assert.notEqual(eventCast(flutter, ctx({ trigger: 'AUTO', people })), undefined);
  });
  it('a playoff round: only when the club plays it this turn', () => {
    const eve = ev({ id: 'eve', trigger: 'AUTO', when: { playoffRound: ['BOWL'] } });
    assert.equal(eventOpen(eve, ctx({ trigger: 'AUTO' })), false);
    assert.equal(eventOpen(eve, ctx({ trigger: 'AUTO', playoffRound: 'CONFERENCE' })), false);
    assert.equal(eventOpen(eve, ctx({ trigger: 'AUTO', playoffRound: 'BOWL' })), true);
  });
});

describe('a scene read from a letter (T15-03, docs/02 §10.12 の2)', () => {
  it('a step smaller: affinity L→M→S→none, morale halved, knack levels halved down; flags and dating stay', () => {
    const cast = { A: 'P1', B: 'P2' };
    const effects = [
      { type: 'AFFINITY', role: 'A', size: 'L' },
      { type: 'AFFINITY', role: 'B', size: 'S' },
      { type: 'MORALE', size: 'M' },
      { type: 'MORALE', role: 'A', size: 'S' },
      { type: 'KNACK', role: 'A', levels: 1 },
      { type: 'KNACK', role: 'B', levels: 2 },
      { type: 'FLAG', flag: 'met', role: 'A' },
      { type: 'DATING', role: 'A' },
    ] as const;
    const full = eventDeltas(effects, cast, rel);
    const d = letterDeltas(effects, cast, rel);
    assert.deepEqual([...full.affinity], [['P1', 8], ['P2', 2]]);
    assert.deepEqual([...d.affinity], [['P1', 4]]);
    assert.deepEqual([...d.morale], [['TEAM', 2], ['P1', 1]]);
    assert.deepEqual([...d.knacks], [['P2', 1]]);
    assert.deepEqual(d.flags, ['P1:met']);
    assert.deepEqual(d.dating, ['P1']);
  });

  it('a liked topic (T15-08): her affinity one size larger, L stays, the others as they are; plain points up a size', () => {
    const effects = [
      { type: 'AFFINITY', role: 'A', size: 'S' },
      { type: 'AFFINITY', role: 'A', size: 'L' },
      { type: 'AFFINITY', role: 'B', size: 'S' },
      { type: 'MORALE', role: 'A', size: 'S' },
    ] as const;
    const cast = { A: 'P1', B: 'P2' };
    const d = eventDeltas(likedEffects(effects, 'A'), cast, rel);
    assert.deepEqual([...d.affinity], [['P1', rel.affinity.M + rel.affinity.L], ['P2', rel.affinity.S]]);
    assert.deepEqual([...d.morale], [['P1', rel.morale.S]]);
    assert.equal(largerPoints(rel.affinity.S, rel), rel.affinity.M);
    assert.equal(largerPoints(rel.affinity.M, rel), rel.affinity.L);
    assert.equal(largerPoints(rel.affinity.L, rel), rel.affinity.L);
    assert.equal(largerPoints(1, rel), rel.affinity.S);
  });
});

describe('messages while studying (T15-04, docs/02 §10.12 の3)', () => {
  const msg = (o: Record<string, unknown>) =>
    ev({
      kind: 'MESSAGE',
      trigger: 'LEARNING',
      scenes: [],
      cast: [{ role: 'A', where: { unique: true } }],
      message: { textFr: 'x', textJa: 'x', words: ['a', 'b'], replies: [1, 2, 3].map((i) => ({ textFr: `r${i}`, textJa: 'r', reactionJa: 'r', ...(i === 1 ? { right: true } : {}) })) },
      ...o,
    });
  it('always comes for the sender (cast A), the draw told apart by its number', () => {
    const list = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => msg({ id }));
    const c = ctx({ trigger: 'LEARNING', partner: 'P2', slot: 'DAY' });
    const picks = new Set<string>();
    for (let n = 0; n < 12; n++) {
      const p = pickEvent(list, { ...c, draw: n }, rel);
      assert.ok(p);
      assert.deepEqual(p.cast, { A: 'P2' });
      picks.add(p.event.id);
    }
    assert.ok(picks.size > 2, [...picks].join());
    assert.deepEqual(pickEvent(list, { ...c, draw: 3 }, rel), pickEvent(list, { ...c, draw: 3 }, rel));
    // Not for a talk, and a talk's event is not a message.
    assert.equal(pickEvent(list, ctx(), rel), undefined);
    assert.equal(pickEvent([ev({ id: 't', cast: [{ role: 'A', char: 'eva' }] })], c, rel), undefined);
  });
});
