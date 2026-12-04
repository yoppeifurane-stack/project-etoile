import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CharacterSchema, checkEvents, EventSchema, type CharacterDef, type EventDef } from '../src/index.ts';

const contentDir = new URL('../../../content/', import.meta.url).pathname;
const chars: CharacterDef[] = ['sophie', 'eva', 'valeria'].map((id) => CharacterSchema.parse(JSON.parse(readFileSync(`${contentDir}characters/${id}.json`, 'utf8'))));
const ev = (o: Record<string, unknown>): EventDef =>
  EventSchema.parse({ id: 'e', kind: 'DAILY', trigger: 'TALK', titleJa: 't', cast: [{ role: 'A', where: {} }], scenes: [{ speaker: 'A', textJa: 'x' }], ...o });
const issues = (...events: EventDef[]) => checkEvents(events.map((event) => ({ pack: 'p', event })), chars).map((i) => `${i.severity}:${i.where}`);

describe('the events lint (T6-09, docs/02 §11.8)', () => {
  it('passes a plain event', () => assert.deepEqual(issues(ev({})), []));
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
  it('finds flags no event sets, a missing after, and a repeatable story', () => {
    assert.ok(issues(ev({ requires: { flags: ['ghost'] } })).length > 0);
    assert.ok(issues(ev({ requires: { after: ['nope'] } })).length > 0);
    assert.ok(issues(ev({ kind: 'STORY', repeatable: true })).length > 0);
  });
});
