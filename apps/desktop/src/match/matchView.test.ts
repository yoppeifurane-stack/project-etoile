/** T20-03: the viewer's reading of the plays — the big result, the drive, the momentum. */
import { describe, expect, it } from 'vitest';
import type { PlayView } from '../ipc/protocol.ts';
import { driveOf, momentumOf, resultOf, signedYards } from './matchView.ts';

const play = (no: number, x: Partial<PlayView> = {}): PlayView => ({
  no, period: 1, clock: 600, offense: 'HOME', down: 1, distance: 10, ballOn: 25, drive: 1, kind: 'RUN', result: 'RUN', yards: 3,
  firstDown: false, score: { home: 0, away: 0 }, text: '', key: false, abilities: [], checks: [], factors: [], ...x,
});

describe('resultOf (T20-03)', () => {
  it('a score gold, a turnover or a sack red, a gain green, the rest plain', () => {
    expect(resultOf(play(1, { scoreType: 'TOUCHDOWN' }))).toEqual({ key: 'TD', tone: 'gold' });
    expect(resultOf(play(1, { kind: 'FIELD_GOAL', result: 'FG_GOOD', scoreType: 'FIELD_GOAL' })).key).toBe('FG');
    expect(resultOf(play(1, { kind: 'FIELD_GOAL', result: 'FG_MISS' }))).toEqual({ key: 'FG_MISS', tone: 'red' });
    expect(resultOf(play(1, { kind: 'PAT', result: 'PAT_MISS' })).key).toBe('TRY_MISS');
    expect(resultOf(play(1, { kind: 'PASS', result: 'INTERCEPTION', turnover: 'INTERCEPTION' })).tone).toBe('red');
    expect(resultOf(play(1, { result: 'FUMBLE', turnover: 'FUMBLE' })).key).toBe('FUMBLE');
    expect(resultOf(play(1, { kind: 'PASS', result: 'SACK', yards: -7 }))).toEqual({ key: 'SACK', yards: -7, tone: 'red' });
    expect(resultOf(play(1, { result: 'PENALTY_DEFENSE' })).key).toBe('PENALTY');
    expect(resultOf(play(1, { kind: 'PUNT', result: 'PUNT' })).key).toBe('PUNT');
    expect(resultOf(play(1, { kind: 'KICKOFF', result: 'KICK_RETURN' })).key).toBe('KICK');
    expect(resultOf(play(1, { kind: 'PASS', result: 'INCOMPLETE', yards: 0 })).key).toBe('INCOMPLETE');
    expect(resultOf(play(1, { yards: 11, firstDown: true }))).toEqual({ key: 'FIRST', yards: 11, tone: 'green' });
    expect(resultOf(play(1, { yards: -2 }))).toEqual({ key: 'GAIN', yards: -2, tone: 'plain' });
  });
  it('signed yards', () => {
    expect([signedYards(12), signedYards(-3), signedYards(0)]).toEqual(['+12', '−3', '0']);
  });
});

describe('driveOf (T20-03)', () => {
  it("the last play's drive: the same offense and drive number, in order", () => {
    const plays = [play(1, { drive: 1 }), play(2, { offense: 'AWAY', drive: 2 }), play(3, { drive: 3 }), play(4, { drive: 3 })];
    expect(driveOf(plays).map((p) => p.no)).toEqual([3, 4]);
    expect(driveOf([])).toEqual([]);
  });
});

describe('momentumOf (T20-03)', () => {
  it("the user's gains and points lean it her way; the other side's, away; a turnover against", () => {
    const mine = [play(1, { yards: 12, firstDown: true }), play(2, { yards: 8, scoreType: 'TOUCHDOWN', score: { home: 7, away: 0 } })];
    expect(momentumOf(mine, 'HOME')).toBeGreaterThan(0);
    expect(momentumOf(mine, 'AWAY')).toBeLessThan(0);
    expect(momentumOf([play(1, { kind: 'PASS', result: 'INTERCEPTION', turnover: 'INTERCEPTION' })], 'HOME')).toBeLessThan(0);
    expect(momentumOf([], 'HOME')).toBe(0);
  });
  it('stays within −100..100 and whole', () => {
    const many = Array.from({ length: 20 }, (_, i) => play(i + 1, { scoreType: 'TOUCHDOWN', score: { home: 7 * (i + 1), away: 0 } }));
    const m = momentumOf(many, 'HOME');
    expect(m).toBeLessThanOrEqual(100);
    expect(Number.isInteger(m)).toBe(true);
  });
});
