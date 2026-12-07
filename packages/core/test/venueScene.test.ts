import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PERSONALITIES, SceneLinesSchema, VENUE_IDS, VenuesSchema } from '@etoile/content';
import { sceneStage, venueChoice, venueScene, type VenueSceneInput } from '../src/index.ts';

const read = (f: string) => JSON.parse(readFileSync(new URL(`../../../content/scenes/${f}`, import.meta.url), 'utf8'));
const lines = SceneLinesSchema.parse(read('lines.json'));
const venues = VenuesSchema.parse(read('venues.json'));
const input = (o: Partial<Omit<VenueSceneInput, 'partner'>> & { partner?: Partial<VenueSceneInput['partner']> } = {}): VenueSceneInput => ({
  seed: 5n,
  date: '2027-10-05',
  slot: 'NIGHT',
  venue: 'sauna',
  romance: 1,
  ...o,
  partner: { playerId: 'P1', personality: 'FIERY', level: 2, dating: false, ...o.partner },
});

describe('the scene of an intimate spot (T13-02, docs/02 §11.13)', () => {
  it('the stage: the level, or dating at romance 2 only', () => {
    assert.equal(sceneStage(2, false, 1, lines), 'FRIEND');
    assert.equal(sceneStage(3, false, 1, lines), 'CLOSE');
    assert.equal(sceneStage(5, false, 1, lines), 'BOND');
    assert.equal(sceneStage(5, true, 2, lines), 'LOVER');
    assert.equal(sceneStage(5, true, 1, lines), 'BOND');
  });

  it('every spot, personality and reachable stage: 4 lines (3–5), one declining choice; deterministic', () => {
    for (const v of venues.venues)
      for (const p of PERSONALITIES)
        for (const [level, dating] of [[v.minLevel, false], [5, false], [5, true]] as const)
          for (const romance of [0, 1, 2]) {
            const i = input({ venue: v.id, romance, partner: { personality: p, level, dating } });
            const s = venueScene(i, lines);
            assert.ok(s.lines.length >= 3 && s.lines.length <= 5, `${v.id} ${p} ${level}`);
            assert.deepEqual(s.lines.map((l) => l.speaker), ['NARRATION', 'A', 'A', 'GM']);
            assert.equal(s.choices.filter((c) => c.decline).length, 1);
            assert.deepEqual(venueScene(i, lines), s);
          }
    assert.equal(VENUE_IDS.length, venues.venues.length);
  });

  it('romance 0 never says a romance line', () => {
    const romantic = new Set(Object.values(lines.personality).flatMap((by) => Object.values(by).flat().filter((l) => (l.romance ?? 0) > 0).map((l) => l.textJa)));
    for (let i = 0; i < 300; i++) {
      const s = venueScene(input({ seed: BigInt(i), romance: 0, partner: { level: 5, personality: PERSONALITIES[i % 8]! } }), lines);
      for (const l of s.lines) assert.ok(!romantic.has(l.textJa));
    }
  });

  it('the choice: the declining one adds nothing; a choice she does not like adds nothing and says the other reply', () => {
    assert.equal(venueChoice(input(), 'leave', lines).affinity, undefined);
    assert.equal(venueChoice(input(), 'warm', lines).affinity, 'S');
    assert.equal(venueChoice(input({ partner: { personality: 'FIERY' } }), 'playful', lines).affinity, 'S');
    const cool = venueChoice(input({ partner: { personality: 'SENSITIVE' } }), 'playful', lines);
    assert.equal(cool.affinity, undefined);
    assert.equal(cool.reply[0]!.textJa, lines.choices.FRIEND!.find((c) => c.id === 'playful')!.otherReply![0]!.textJa);
    // No choice (the slot moved on): the declining one.
    assert.equal(venueChoice(input(), undefined, lines).choice.id, 'leave');
  });
});
