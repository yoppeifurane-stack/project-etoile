import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '@etoile/engine';
import {
  coachRatingsOf,
  formerPlayerStaff,
  formerRole,
  generateStaff,
  growthFactorOf,
  overallOf,
  scoutPointsOf,
  staffSalary,
  type StaffRatings,
} from '../src/index.ts';
import { content } from './support/content.ts';

const s = content().staff;
const d = content().draft;
const r = (x: number, o: Partial<StaffRatings> = {}): StaffRatings => ({
  offPlaycalling: x, defPlaycalling: x, adaptability: x, gameManagement: x, discipline: x, development: x, scouting: x, ...o,
}); // prettier-ignore
const opts = { personalities: ['LEADER', 'COOL'], specialties: ['QB', 'OL', 'FR'] };

describe('staff (T4-11, docs/02 §8.6)', () => {
  it('generated staff: around the level, the salary by rating, deterministic', () => {
    const a = generateStaff('HC', 70, createRng(1n, 'x'), s, opts);
    const b = generateStaff('HC', 70, createRng(1n, 'x'), s, opts);
    assert.deepEqual(a, b);
    assert.ok(Math.abs(overallOf('HC', a.ratings) - 70) < 8);
    const sc = generateStaff('SCOUT', 50, createRng(2n, 'x'), s, opts);
    assert.ok(opts.specialties.includes(sc.ratings.specialty!));
    assert.ok(staffSalary('HC', 90, s) > staffSalary('HC', 50, s));
    assert.ok(staffSalary('HC', 95, s) <= 8 && staffSalary('SCOUT', 25, s) === 0.3);
  });

  it('the engine’s coach ratings: the HC, the OC and DC calling, the analytics bonus', () => {
    assert.deepEqual(coachRatingsOf({}, 1, s), { offPlaycalling: 50, defPlaycalling: 50, adaptability: 50, gameManagement: 50, discipline: 50 });
    const c = coachRatingsOf({ HC: r(60), OC: r(80), DC: r(40) }, 5, s);
    assert.deepEqual(c, { offPlaycalling: 90, defPlaycalling: 50, adaptability: 60, gameManagement: 60, discipline: 60 });
    assert.equal(coachRatingsOf({ HC: r(60) }, 1, s).offPlaycalling, 60);
  });

  it('growth factor and scout points', () => {
    assert.equal(growthFactorOf(60, s), 1);
    assert.ok(Math.abs(growthFactorOf(100, s) - 1.2) < 1e-9);
    assert.equal(growthFactorOf(0, s), 0.8);
    assert.equal(scoutPointsOf(50, false, d, s), 20);
    assert.ok(Math.abs(scoutPointsOf(50, true, d, s) - 26) < 1e-9);
  });

  it('a retired player as a coach: who qualifies, her role, abilities one rarity down (D-06)', () => {
    const p = { position: 'QB', awr: 80, prc: 76, personality: 'FIERY', abilities: [{ id: 'QB_MAESTRO', rarity: 'LEGENDARY' }, { id: 'QB_SURGEON', rarity: 'ELITE' }, { id: 'GEN_X', rarity: 'UNCOMMON' }] };
    const c = formerPlayerStaff(p, createRng(3n, 'f'), s, opts.specialties)!;
    assert.equal(c.role, 'OC');
    assert.deepEqual(c.teachable, [{ id: 'QB_MAESTRO', rarity: 'ELITE' }, { id: 'QB_SURGEON', rarity: 'RARE' }]);
    assert.equal(formerPlayerStaff({ ...p, awr: 50, prc: 50 }, createRng(3n, 'f'), s, opts.specialties), undefined);
    assert.ok(formerPlayerStaff({ ...p, awr: 50, prc: 50, personality: 'LEADER' }, createRng(3n, 'f'), s, opts.specialties));
    assert.equal(formerRole('CB'), 'DC');
    assert.equal(formerRole('K'), 'SCOUT');
  });
});
