/**
 * T12-08: collab tickets (300 learning points each) and the three cards of a ticket.
 * @see docs/02 §10.11
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { collabProposals, collabRelations, collabTodayPick, guestWeight, ticketsFrom, type CollabMain, type CollabMaterials } from '../src/index.ts';

// The JSON is checked by content:lint; here it is read as the materials' shape.
const read = <T,>(p: string): T => JSON.parse(readFileSync(new URL(`../../../content/${p}`, import.meta.url), 'utf8')) as T;
const m: CollabMaterials = {
  places: read<{ places: CollabMaterials['places'] }>('collab/places.json').places,
  scenes: read<{ scenes: CollabMaterials['scenes'] }>('collab/scenes.json').scenes,
  costumes: read<{ costumes: CollabMaterials['costumes'] }>('collab/costumes.json').costumes,
  poses: read<{ poses: CollabMaterials['poses'] }>('collab/poses.json').poses,
  framings: read<{ framings: CollabMaterials['framings'] }>('collab/framings.json').framings,
  pairing: read<CollabMaterials['pairing']>('collab/pairing.json'),
};
const mains: CollabMain[] = readdirSync(new URL('../../../content/characters/', import.meta.url))
  .map((f) => read<{ id: string; role: string; position: string; region: string }>(`characters/${f}`))
  .filter((c) => c.role === 'MAIN')
  .map((c) => ({ key: c.id, position: c.position, region: c.region }));
const main = (k: string) => mains.find((x) => x.key === k)!;
const costumeLevel = new Map(m.costumes.map((c) => [c.key, c.level]));
const ssrScenes = new Set(m.scenes.filter((s) => s.ssr).map((s) => s.key));

describe('collab tickets (T12-08)', () => {
  it('one ticket per 300 points earned, the rest carried', () => {
    assert.deepEqual(ticketsFrom(0, 120, 300), { points: 120, tickets: 0 });
    assert.deepEqual(ticketsFrom(250, 60, 300), { points: 10, tickets: 1 });
    assert.deepEqual(ticketsFrom(290, 620, 300), { points: 10, tickets: 3 });
    assert.deepEqual(ticketsFrom(10, 0, 300), { points: 10, tickets: 0 });
  });

  it('relations: authored friends and rivals, the same unit, the same origin', () => {
    assert.deepEqual(collabRelations(main('eva'), main('sunny'), m), ['FRIENDS', 'RIVALS', 'ORIGIN']);
    assert.deepEqual(collabRelations(main('isabela'), main('sunny'), m), ['FRIENDS', 'UNIT']);
    // Francophones count as the same origin (France, Belgium, Québec).
    assert.ok(collabRelations(main('sophie'), main('chloe'), m).includes('ORIGIN'));
    assert.ok(collabRelations(main('iris'), main('klara'), m).includes('UNIT'));
    assert.deepEqual(collabRelations(main('mio'), main('iris'), m), []);
    const w = m.pairing.weights;
    assert.equal(guestWeight(['FRIENDS', 'UNIT'], false, m), w.base * w.FRIENDS * w.UNIT);
    assert.equal(guestWeight([], true, m), w.base * m.pairing.recent.pairFactor);
  });

  it('three cards, deterministic, different guests, never the partner herself', () => {
    const input = { partner: 'sophie', mains, fanService: 1, recent: [], seed: 'ticket-1' };
    const a = collabProposals(input, m);
    assert.equal(a.length, 3);
    assert.deepEqual(collabProposals(input, m), a);
    assert.equal(new Set(a.map((x) => x.guest)).size, 3);
    assert.ok(a.every((x) => x.partner === 'sophie' && x.guest !== 'sophie'));
    assert.notDeepEqual(collabProposals({ ...input, seed: 'ticket-2' }, m), a);
  });

  it('no outfit above the fan-service level; the outfit and pose fit the place; SSR is a special scene', () => {
    const setting = new Map(m.places.map((p) => [p.key, p.setting]));
    let ssr = 0;
    for (const fs of [0, 1, 2, 3]) {
      for (let i = 0; i < 300; i++) {
        for (const c of collabProposals({ partner: 'eva', mains, fanService: fs, recent: [], seed: `${fs}:${i}` }, m)) {
          assert.ok(costumeLevel.get(c.costume)! <= fs, `${c.costume} at ${fs}`);
          const st = setting.get(c.place)!;
          assert.ok(m.costumes.find((x) => x.key === c.costume)!.settings.includes(st as never));
          const pose = m.poses.find((x) => x.key === c.pose)!;
          assert.ok(!pose.settings || pose.settings.includes(st as never));
          assert.equal(ssrScenes.has(c.scene), c.rarity === 'SSR');
          if (c.rarity === 'SSR') ssr++;
        }
      }
    }
    // About 5 % of the 3,600 cards.
    assert.ok(ssr > 100 && ssr < 280, String(ssr));
  });

  it('friends come up more; a recent pair and a recent scene less', () => {
    const count = (recent: { guest: string; scene: string }[]) => {
      const n = new Map<string, number>();
      for (let i = 0; i < 2000; i++)
        for (const c of collabProposals({ partner: 'sunny', mains, fanService: 0, recent, seed: `s${i}` }, m).slice(0, 1)) n.set(c.guest, (n.get(c.guest) ?? 0) + 1);
      return n;
    };
    const free = count([]);
    assert.ok((free.get('eva') ?? 0) > 3 * (free.get('mio') ?? 0), JSON.stringify([...free]));
    const recent = count([{ guest: 'eva', scene: 'AFTER_PRACTICE' }]);
    assert.ok((recent.get('eva') ?? 0) < (free.get('eva') ?? 0) / 2);
  });
});

describe("today's collab picture (T12-10)", () => {
  const done = [
    { requestId: 3, partner: 'eva', guest: 'sophie' },
    { requestId: 1, partner: 'mio', guest: 'eva' },
    { requestId: 2, partner: 'mio', guest: 'chloe' },
  ];
  it('one with the partner in it, the same all day, none when she is in none', () => {
    const a = collabTodayPick(done, 'eva', '2026-12-06', 4);
    assert.ok(a && [1, 3].includes(a.requestId) && a.line >= 0 && a.line < 4);
    assert.deepEqual(collabTodayPick([...done].reverse(), 'eva', '2026-12-06', 4), a);
    assert.equal(collabTodayPick(done, 'chloe', '2026-12-06', 4)?.requestId, 2);
    assert.equal(collabTodayPick(done, 'sunny', '2026-12-06', 4), null);
    const days = new Set(Array.from({ length: 20 }, (_, i) => collabTodayPick(done, 'eva', `2026-12-${String(i + 1).padStart(2, '0')}`, 4)!.requestId));
    assert.deepEqual([...days].sort(), [1, 3]);
  });
});
