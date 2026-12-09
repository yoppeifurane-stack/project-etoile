/** T22-02: the relations among the mains (docs/02 §17.8). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CharacterRelationsSchema, checkRelations } from '../src/index.ts';

const contentDir = new URL('../../../content/', import.meta.url).pathname;
const rel = (relations: { a: string; b: string; kind: string; noteJa: string }[]) => CharacterRelationsSchema.parse({ version: '1', description: 'd', relations });

describe('the relation lint (T22-02)', () => {
  it('flags an unknown name, herself, a pair twice, and fewer than two ties', () => {
    const msgs = checkRelations(
      rel([
        { a: 'x', b: 'y', kind: 'FRIEND', noteJa: 'n' },
        { a: 'y', b: 'x', kind: 'RIVAL', noteJa: 'n' },
        { a: 'z', b: 'z', kind: 'TEASE', noteJa: 'n' },
        { a: 'x', b: 'q', kind: 'CARE', noteJa: 'n' },
      ]),
      ['x', 'y', 'z'],
    ).map((i) => i.message);
    assert.ok(msgs.some((m) => m.includes('q is not a main')));
    assert.ok(msgs.includes('a pair with herself'));
    assert.ok(msgs.some((m) => m.includes('twice')));
    assert.ok(!msgs.some((m) => m.startsWith('x has')));
  });
  it('the content file: every main has at least two ties and no issue', () => {
    const r = CharacterRelationsSchema.parse(JSON.parse(readFileSync(`${contentDir}character_relations.json`, 'utf8')));
    const mains = [...new Set(r.relations.flatMap((x) => [x.a, x.b]))];
    assert.equal(mains.length, 16);
    assert.deepEqual(checkRelations(r, mains), []);
  });
});
