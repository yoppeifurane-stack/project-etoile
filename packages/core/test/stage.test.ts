import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, LOCATIONS, sceneKey, stageCharacter, stageLocation } from '../src/index.ts';

describe('the stage (T6-05, docs/06 §4.0)', () => {
  const base = { seed: 7n, date: '2027-10-05', slot: 'DAY' as const, turnCode: 'W4', away: false };
  it('the place follows the day', () => {
    assert.equal(stageLocation({ ...base, kind: 'GAME' }), 'stadium');
    assert.equal(stageLocation({ ...base, kind: 'TRAVEL', away: true }), 'airport');
    assert.equal(stageLocation({ ...base, kind: 'TRAVEL', away: true, slot: 'NIGHT' }), 'hotel');
    assert.equal(stageLocation({ ...base, kind: 'PRACTICE', turnCode: 'O8' }), 'camp');
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const date = addDays('2027-01-01', i);
      for (const kind of ['OFF', 'PRACTICE', 'RECOVERY', 'GAME', 'TRAVEL'] as const)
        for (const slot of ['DAY', 'NIGHT'] as const)
          for (const away of [false, true]) seen.add(stageLocation({ ...base, date, kind, slot, away, turnCode: i % 9 === 0 ? 'O8' : 'W4' }));
    }
    assert.deepEqual([...seen].sort(), [...LOCATIONS].sort());
    assert.equal(sceneKey('city', 'night', 'rain'), 'city.night.rain');
  });
  it('who stands: the cast first, then the milestone, else a draw that does not repeat the slot before', () => {
    const candidates = ['eva', 'maya', 'sophie'].map((id) => ({ id, weight: 1 }));
    const prev = { date: '2027-10-04', slot: 'NIGHT' as const };
    assert.equal(stageCharacter({ ...base, previous: prev, cast: 'iris', milestone: 'bea', candidates }), 'iris');
    assert.equal(stageCharacter({ ...base, previous: prev, milestone: 'bea', candidates }), 'bea');
    let repeats = 0;
    const counts = new Map<string, number>();
    let last = stageCharacter({ ...base, date: '2027-01-01', previous: { date: '2026-12-31', slot: 'NIGHT' }, candidates });
    for (let i = 0; i < 300; i++) {
      const date = addDays('2027-01-02', i);
      const who = stageCharacter({ ...base, date, previous: { date: addDays(date, -1), slot: 'DAY' }, slot: 'NIGHT', candidates })!;
      const day = stageCharacter({ ...base, date, previous: { date: addDays(date, -1), slot: 'NIGHT' }, candidates })!;
      if (day === last) repeats++;
      last = who;
      counts.set(who, (counts.get(who) ?? 0) + 1);
    }
    assert.ok(repeats < 120);
    assert.equal(counts.size, 3);
    assert.equal(stageCharacter({ ...base, previous: prev, candidates: [] }), undefined);
    assert.equal(stageCharacter({ ...base, previous: prev, candidates: [{ id: 'eva', weight: 1 }] }), 'eva');
  });
});
