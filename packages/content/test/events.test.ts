import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CharacterSchema, checkEvents, duplicateLines, EventSchema, type CharacterDef, type EventDef } from '../src/index.ts';

const contentDir = new URL('../../../content/', import.meta.url).pathname;
const chars: CharacterDef[] = ['sophie', 'eva', 'valeria'].map((id) => CharacterSchema.parse(JSON.parse(readFileSync(`${contentDir}characters/${id}.json`, 'utf8'))));
const ev = (o: Record<string, unknown>): EventDef =>
  EventSchema.parse({ id: 'e', kind: 'DAILY', trigger: 'TALK', titleJa: 't', cast: [{ role: 'A', where: {} }], scenes: [{ speaker: 'A', textJa: 'x' }], ...o });
const issues = (...events: EventDef[]) => checkEvents(events.map((event) => ({ pack: 'p', event })), chars).map((i) => `${i.severity}:${i.where}`);

describe('the events lint (T6-09, docs/02 §11.8)', () => {
  it('passes a plain event', () => assert.deepEqual(issues(ev({})), []));
  it('a story chapter is not open in the preseason alone (T19-06)', () => {
    const st = (phases: string[]) => issues(ev({ kind: 'STORY', cast: [{ role: 'A', char: 'sophie' }], when: { phases } }));
    assert.ok(st(['PRESEASON']).includes('error:e.when.phases'));
    assert.deepEqual(st(['PRESEASON', 'REGULAR']), []);
  });
  it('finds duplicated ids, unknown characters and roles, and a talk without A', () => {
    assert.ok(issues(ev({}), ev({})).includes('error:e.id'));
    assert.ok(issues(ev({ cast: [{ role: 'A', char: 'nobody' }] })).some((x) => x.startsWith('error:e.cast')));
    assert.ok(issues(ev({ effects: [{ type: 'AFFINITY', role: 'B', size: 'S' }] })).some((x) => x.startsWith('error:e.effects')));
    assert.ok(issues(ev({ cast: [{ role: 'B', where: {} }], scenes: [{ speaker: 'B', textJa: 'x' }] })).length > 0);
  });
  it('wants a decline beside an intimate choice and a refusal with acceptLevel', () => {
    assert.ok(issues(ev({ fanService: 1, choices: [{ id: 'a', textJa: 'x', intimate: true }] })).length > 0);
    // A generated cast with fan service only warns (the engine casts adults only).
    assert.deepEqual(issues(ev({ fanService: 1, choices: [{ id: 'a', textJa: 'x', intimate: true }, { id: 'b', textJa: 'y', decline: true }] })), ['warning:e.cast']);
    assert.ok(issues(ev({ choices: [{ id: 'a', textJa: 'x', acceptLevel: 3 }] })).length > 0);
  });
  it('checks a message (T15-04): LEARNING with a message, no scenes, one reply that fits, flags only', () => {
    const replies = (right: number[]) => [0, 1, 2].map((i) => ({ textFr: 'r', textJa: 'r', reactionJa: 'r', ...(right.includes(i) ? { right: true } : {}) }));
    const m = (o: Record<string, unknown> = {}) => ev({ kind: 'MESSAGE', trigger: 'LEARNING', scenes: [], message: { textFr: 'x', textJa: 'x', words: ['a', 'b'], replies: replies([0]) }, ...o });
    assert.deepEqual(issues(m()), []);
    assert.ok(issues(m({ message: { textFr: 'x', textJa: 'x', words: ['a', 'b'], replies: replies([0, 1]) } })).includes('error:e.message.replies'));
    assert.ok(issues(m({ message: { textFr: 'x', textJa: 'x', words: ['a', 'b'], replies: replies([]) } })).includes('error:e.message.replies'));
    assert.ok(issues(m({ scenes: [{ speaker: 'A', textJa: 'x' }] })).includes('error:e.scenes'));
    assert.ok(issues(m({ effects: [{ type: 'AFFINITY', role: 'A', size: 'L' }] })).includes('error:e.effects'));
    assert.ok(issues(m({ message: undefined })).includes('error:e.message'));
    assert.ok(issues(ev({ scenes: [] })).includes('error:e.scenes'));
    assert.ok(issues(ev({ kind: 'MESSAGE' })).includes('error:e.kind'));
    assert.throws(() => m({ message: { textFr: 'x', textJa: 'x', words: ['a', 'b'], replies: replies([0]).slice(0, 2) } }));
  });
  it('finds flags no event sets, a missing after, and a repeatable story', () => {
    assert.ok(issues(ev({ requires: { flags: ['ghost'] } })).length > 0);
    assert.ok(issues(ev({ requires: { after: ['nope'] } })).length > 0);
    assert.ok(issues(ev({ kind: 'STORY', repeatable: true })).length > 0);
  });
});

describe('the romance lint (T7-17, docs/02 §11.5)', () => {
  const yes = { id: 'yes', textJa: 'x', effects: [{ type: 'DATING', role: 'A' }] };
  const no = { id: 'no', textJa: 'y', decline: true };
  const confession = (o: Record<string, unknown> = {}) => ev({ romance: 2, requires: { relation: { A: 'NOT_DATING' }, dating: 'OPEN' }, choices: [yes, no], ...o });
  it('passes a confession with a decline', () => assert.deepEqual(issues(confession()), []));
  it('wants romance 2, a decline, NOT_DATING, and never dating without a choice', () => {
    assert.ok(issues(confession({ romance: 1 })).includes('error:e.romance'));
    assert.ok(issues(confession({ choices: [yes] })).includes('error:e.choices'));
    assert.ok(issues(confession({ requires: {} })).includes('error:e.requires.relation'));
    assert.ok(issues(ev({ romance: 2, requires: { relation: { A: 'NOT_DATING' } }, effects: [{ type: 'DATING', role: 'A' }] })).includes('error:e.effects'));
    assert.ok(issues(confession({ choices: [yes, { ...no, effects: [{ type: 'DATING', role: 'A' }] }] })).includes('error:e.choices'));
  });
  it('wants DATING for an anniversary and the lovers events at romance 2', () => {
    assert.ok(issues(ev({ romance: 2, trigger: 'AUTO', when: { anniversaryOf: 'A' } })).includes('error:e.requires.relation'));
    assert.ok(issues(ev({ romance: 1, requires: { relation: { A: 'DATING' } } })).includes('error:e.romance'));
    assert.deepEqual(issues(ev({ romance: 2, trigger: 'AUTO', when: { anniversaryOf: 'A' }, requires: { relation: { A: 'DATING' } } })), []);
  });
});

describe('the living-together lint (ADR-029, docs/02 §11.5)', () => {
  const yes = { id: 'yes', textJa: 'x', effects: [{ type: 'LIVING_START', role: 'A' }] };
  const no = { id: 'no', textJa: 'y', decline: true };
  const req = { relation: { A: 'DATING' }, living: { A: 'NOT_LIVING' }, solePartner: 'A' };
  const invite = (o: Record<string, unknown> = {}) => ev({ romance: 2, trigger: 'AUTO', repeatable: true, cooldownDays: 60, maxTimes: 2, requires: req, choices: [yes, no], ...o });
  it('passes an invitation with a decline beside it', () => assert.deepEqual(issues(invite()), []));
  it('wants romance 2, a decline that does not start it, DATING, NOT_LIVING and the only partner', () => {
    assert.ok(issues(invite({ romance: 1 })).includes('error:e.romance'));
    assert.ok(issues(invite({ choices: [yes] })).includes('error:e.choices'));
    assert.ok(issues(invite({ choices: [yes, { ...no, effects: [{ type: 'LIVING_START', role: 'A' }] }] })).includes('error:e.choices'));
    assert.ok(issues(invite({ requires: { ...req, solePartner: undefined } })).includes('error:e.requires'));
    assert.ok(issues(invite({ requires: { ...req, living: {} } })).includes('error:e.requires'));
    assert.ok(issues(invite({ requires: { ...req, relation: {} } })).includes('error:e.requires'));
    assert.ok(issues(ev({ romance: 2, requires: req, effects: [{ type: 'LIVING_START', role: 'A' }] })).includes('error:e.effects'));
  });
  it('the living events: romance 2 and DATING; maxTimes only when repeatable', () => {
    const life = (o: Record<string, unknown> = {}) => ev({ romance: 2, trigger: 'AUTO', requires: { relation: { A: 'DATING' }, living: { A: 'LIVING' } }, ...o });
    assert.deepEqual(issues(life()), []);
    assert.ok(issues(life({ romance: 1 })).includes('error:e.romance'));
    assert.ok(issues(life({ requires: { living: { A: 'LIVING' } } })).includes('error:e.requires.relation'));
    assert.ok(issues(invite({ repeatable: false })).includes('error:e.maxTimes'));
  });
});

describe("the messages' words (T15-05, docs/02 §10.12 の3)", async () => {
  const { checkMessageWords, hasWord } = await import('../src/index.ts');
  const deck = (cefr: string, lemmas: string[]) => ({ id: 'd', name: 'd', cefr, source: 's', license: 'l', items: lemmas.map((lemma, i) => ({ id: `x${i}`, lemma, pos: 'n', meanings: ['m'], exampleFr: 'x', exampleJa: 'x' })) }) as never;
  const decks = [deck('A1', ['aller', 'café', 'jour']), deck('B2', ['flâner'])];
  const msg = (words: string[], fr = 'On va au café ce jour ?') =>
    ev({ kind: 'MESSAGE', trigger: 'LEARNING', scenes: [], message: { textFr: fr, textJa: 'x', words, replies: [0, 1, 2].map((i) => ({ textFr: i ? 'Non.' : 'Oui, flânons !', textJa: 'r', reactionJa: 'r', ...(i === 0 ? { right: true } : {}) })) } });
  const run = (...es: EventDef[]) => checkMessageWords(es.map((event) => ({ pack: 'p', event })), decks).map((i) => i.message);
  it('finds a form as a whole word, case aside', () => {
    assert.equal(hasWord('On va au Café ?', 'café'), true);
    assert.equal(hasWord("L'escalier", 'escalier'), true);
    assert.equal(hasWord('cafés', 'café'), false);
    assert.equal(hasWord('Jour', 'jou'), false);
  });
  it('each word in a deck and in the text; one easy word a message; mostly A1–A2', () => {
    assert.deepEqual(run(msg(['aller:va', 'café'])), []);
    assert.ok(run(msg(['aller', 'café'])).some((m) => m.includes('"aller"')));
    assert.ok(run(msg(['café', 'ghost'])).some((m) => m.includes('ghost is in no deck')));
    assert.ok(run(msg(['flâner:flânons', 'flâner:flânons'])).some((m) => m === 'no A1–A2 word'));
    assert.ok(run(msg(['café', 'flâner:flânons'])).some((m) => m.includes('% of the messages')));
  });
});

describe('the banter events (T22-01, docs/02 §17.8)', () => {
  const pack = JSON.parse(readFileSync(`${contentDir}events/group_banter.json`, 'utf8')) as { events: unknown[] };
  const events = pack.events.map((e) => EventSchema.parse(e));
  const mains = ['bea', 'bree', 'camille', 'chloe', 'eva', 'iris', 'isabela', 'klara', 'maya', 'mila', 'mio', 'naomi', 'nico', 'seraphina', 'sophie', 'sunny'];
  it('24 or more, each with two or three mains on the stage', () => {
    assert.ok(events.length >= 24);
    for (const e of events) {
      const cast = e.cast.map((c) => ('char' in c ? c.char : undefined));
      assert.ok(cast.length >= 2 && cast.length <= 3, e.id);
      assert.ok(cast.every((c) => c !== undefined && mains.includes(c)), e.id);
      assert.ok(new Set(e.scenes.filter((s) => /^[A-C]$/.test(s.speaker)).map((s) => s.speaker)).size >= 2, `${e.id}: two speak`);
    }
  });
  it('each of the sixteen mains is in three or more', () => {
    for (const m of mains) assert.ok(events.filter((e) => e.cast.some((c) => 'char' in c && c.char === m)).length >= 3, m);
  });
});

describe('the duplicate lines (T22-06)', () => {
  const line = (id: string, char: string, textJa: string) =>
    ({ pack: 'p', event: ev({ id, cast: [{ role: 'A', char }], scenes: [{ speaker: 'A', textJa }, { speaker: 'NARRATION', textJa: '夏の夜、ホテルの屋上のナイトプール。' }] }) });
  it('warns when another speaker says the same sentence; not her own phrase, a variant, the narration or a short one', () => {
    const w = duplicateLines([
      line('a_1', 'sophie', 'グラウンドでは選手とGM。それは分かってるの。'),
      line('b_1', 'eva', 'グラウンドでは選手とGM。だから返事は正直に。'),
      line('a_2', 'sophie', 'グラウンドでは選手とGM。また言っちゃった。'),
      line('a_1f', 'eva', 'それは分かってるの。'),
      line('c_1', 'valeria', 'ありがとう。'),
    ]);
    assert.deepEqual(w.map((x) => `${x.severity}:${x.where}`), ['warning:b_1']);
  });
});
