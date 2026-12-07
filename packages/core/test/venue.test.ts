import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VenuesSchema } from '@etoile/content';
import { inviteChance, venueLock, venueStates, mondayOf, type VenueCandidate } from '../src/index.ts';

const venues = VenuesSchema.parse(JSON.parse(readFileSync(new URL('../../../content/scenes/venues.json', import.meta.url), 'utf8')));
const v = (id: string) => venues.venues.find((x) => x.id === id)!;
const cand = (o: Partial<VenueCandidate> = {}): VenueCandidate => ({ playerId: 'P1', personality: 'LEADER', level: 3, visitsThisWeek: 0, ...o });

describe('intimate spots (ADR-018, docs/02 §11.13)', () => {
  it('the week starts on Monday', () => {
    assert.equal(mondayOf('2027-10-04'), '2027-10-04'); // a Monday
    assert.equal(mondayOf('2027-10-10'), '2027-10-04'); // the Sunday
    assert.equal(mondayOf('2027-10-11'), '2027-10-11');
  });

  it('a spot opens with the facility level and the fan-service setting', () => {
    assert.equal(venueLock(v('sauna'), { facilityLevel: 1, fanService: 1 }), 'FAN_SERVICE');
    assert.equal(venueLock(v('sauna'), { facilityLevel: 1, fanService: 2 }), undefined);
    assert.equal(venueLock(v('pool'), { facilityLevel: 1, fanService: 3 }), 'FACILITY');
    assert.equal(venueLock(v('massage'), { facilityLevel: 4, fanService: 2 }), 'FAN_SERVICE');
    assert.equal(venueLock(v('massage'), { facilityLevel: 4, fanService: 3 }), undefined);
    assert.equal(venueLock(v('spa'), { facilityLevel: 1, fanService: 3 }), undefined);
  });

  it('only a close enough main invites, once a week, and more with the level and a lively personality', () => {
    assert.equal(inviteChance(v('sauna'), cand({ level: 1 }), venues), 0);
    assert.equal(inviteChance(v('massage'), cand({ level: 3 }), venues), 0);
    assert.ok(inviteChance(v('massage'), cand({ level: 4 }), venues) > 0);
    assert.equal(inviteChance(v('sauna'), cand({ visitsThisWeek: 1 }), venues), 0);
    assert.ok(inviteChance(v('sauna'), cand({ level: 5 }), venues) > inviteChance(v('sauna'), cand({ level: 2 }), venues));
    assert.ok(inviteChance(v('sauna'), cand({ personality: 'MOODMAKER' }), venues) > inviteChance(v('sauna'), cand({ personality: 'SENSITIVE' }), venues));
  });

  it('who is there and who invites: deterministic, one spot a main, none at a locked spot', () => {
    const candidates = Array.from({ length: 16 }, (_, i) => cand({ playerId: `P${i + 1}`, level: 4 }));
    const o = { seed: 11n, date: '2027-10-05', slot: 'NIGHT', place: 'FACILITY' as const, facilityLevel: 2, fanService: 2, candidates };
    const a = venueStates(o, venues);
    assert.deepEqual(venueStates(o, venues), a);
    assert.deepEqual(a.map((s) => [s.venue.id, s.locked]), [['sauna', undefined], ['pool', undefined], ['jacuzzi', 'FACILITY'], ['massage', 'FAN_SERVICE']]);
    const all = a.flatMap((s) => s.present);
    assert.equal(new Set(all).size, all.length);
    for (const s of a) for (const p of s.inviters) assert.ok(s.present.includes(p));
    assert.ok(a[0]!.present.length > 0 && a[0]!.inviters.length > 0);
  });

  it('about the content rates: there in a share near `presence`, inviting near the chance', () => {
    let here = 0;
    let asked = 0;
    const n = 2000;
    for (let i = 0; i < n; i++) {
      const s = venueStates({ seed: BigInt(i + 1), date: '2027-10-05', slot: 'NIGHT', place: 'OUTSIDE', facilityLevel: 1, fanService: 3, candidates: [cand({ level: 3 })] }, venues)[0]!;
      here += s.present.length;
      asked += s.inviters.length;
    }
    assert.ok(Math.abs(here / n - venues.rules.presence) < 0.04);
    assert.ok(Math.abs(asked / here - inviteChance(v('nightpool'), cand({ level: 3 }), venues)) < 0.05);
  });
});
