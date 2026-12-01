/**
 * Attribute codes (docs/04 §2) and the standard test roster.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ATTR_CODES,
  MENTAL_ATTRS,
  PHYSICAL_ATTRS,
  SLOT_POSITION,
  isMental,
  isPhysical,
  standardTeam,
  type Slot,
} from '../../src/index.ts';

describe('attribute codes (docs/04 §2, §2.0)', () => {
  it('has the 48 codes, each once', () => {
    assert.equal(ATTR_CODES.length, 48);
    assert.equal(new Set(ATTR_CODES).size, 48);
    for (const code of ATTR_CODES) assert.match(code, /^[A-Z]{3}$/);
  });

  it('classifies physical (7) and mental (8) attributes', () => {
    assert.deepEqual([...PHYSICAL_ATTRS].sort(), ['ACC', 'AGI', 'INJ', 'JMP', 'SPD', 'STA', 'STR']);
    assert.deepEqual([...MENTAL_ATTRS].sort(), [
      'AWR',
      'BCV',
      'CMP',
      'DEC',
      'DSC',
      'PKT',
      'PRC',
      'RDP',
    ]);
    assert.ok(isPhysical('SPD') && !isMental('SPD'));
    assert.ok(isMental('RDP') && !isPhysical('RDP'));
    assert.ok(!isPhysical('CTH') && !isMental('CTH'));
  });
});

describe('slots', () => {
  it('maps every slot to the position it is played as (returners have none)', () => {
    assert.equal(SLOT_POSITION.X, 'WR');
    assert.equal(SLOT_POSITION.Y3, 'TE');
    assert.equal(SLOT_POSITION.LG, 'OG');
    assert.equal(SLOT_POSITION.NT, 'DT');
    assert.equal(SLOT_POSITION.OLB_L, 'OLB');
    assert.equal(SLOT_POSITION.MLB, 'ILB');
    assert.equal(SLOT_POSITION.FS, 'S');
    assert.equal(SLOT_POSITION.KR, null);
  });
});

describe('standard roster (test and development data)', () => {
  const team = standardTeam('HOME');
  const ids = new Set(team.players.map((p) => p.id));

  it('has unique player ids prefixed with the team id', () => {
    assert.equal(ids.size, team.players.length);
    for (const id of ids) assert.match(id, /^HOME-[A-Z]+\d+$/);
  });

  it('rates every player 70 in every attribute, normal condition, 100 at the own position', () => {
    for (const p of team.players) {
      for (const code of ATTR_CODES) assert.equal(p.attrs[code], 70, `${p.id} ${code}`);
      assert.equal(p.condition, 'NORMAL');
      assert.equal(p.fit[p.position], 100);
      assert.deepEqual(p.abilities, []);
    }
  });

  it('has a starter and a backup for every slot, all on the roster', () => {
    for (const slot of Object.keys(SLOT_POSITION) as Slot[]) {
      const depth = team.depth[slot];
      assert.ok(depth && depth.length >= 2, `${slot}: starter and backup`);
      assert.equal(new Set(depth).size, depth.length, `${slot}: same player twice`);
      for (const id of depth) assert.ok(ids.has(id), `${slot}: ${id} not on the roster`);
    }
  });

  it('starts players at their own position', () => {
    const byId = new Map(team.players.map((p) => [p.id, p]));
    for (const [slot, position] of Object.entries(SLOT_POSITION)) {
      if (!position) continue;
      const starter = byId.get(team.depth[slot as Slot]![0]!)!;
      assert.equal(starter.position, position, slot);
    }
  });

  it('has backups at every position', () => {
    const count = (pos: string) => team.players.filter((p) => p.position === pos).length;
    for (const pos of [
      'QB',
      'RB',
      'WR',
      'TE',
      'OT',
      'OG',
      'C',
      'DE',
      'DT',
      'OLB',
      'ILB',
      'CB',
      'S',
    ]) {
      assert.ok(count(pos) >= 2, pos);
    }
  });

  it('is the same every time and independent per team', () => {
    assert.deepEqual(standardTeam('HOME'), standardTeam('HOME'));
    assert.equal(standardTeam('AWAY').players[0]!.id, 'AWAY-QB1');
  });
});
