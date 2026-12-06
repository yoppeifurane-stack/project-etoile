import { describe, expect, it } from 'vitest';
import { homeBackground, type CollabArt } from './background.ts';
import type { StageData } from '../ipc/protocol.ts';

const eva = { id: 'eva', name: 'Eva' } as unknown as NonNullable<StageData['character']>; // only passed through
const art = (n: number): CollabArt => ({ requestId: n, hash: `h${n}`, url: `/collab/h${n}.png`, partner: 'eva', guest: 'sunny' });

describe('homeBackground (T12-00, ADR-016)', () => {
  it('by default shows the stage: the character, else the memorial, else nothing', () => {
    expect(homeBackground({ character: eva, memorial: 'm1' })).toEqual({ kind: 'character', character: eva });
    expect(homeBackground({ memorial: 'm1' })).toEqual({ kind: 'memorial', hash: 'm1' });
    expect(homeBackground({})).toEqual({ kind: 'none' });
  });
  it("puts today's picture first, then the favourite collaboration art (T12-10)", () => {
    expect(homeBackground({ character: eva, collab: { today: art(1), favorite: art(2) } })).toEqual({ kind: 'collab', art: art(1), today: true });
    expect(homeBackground({ character: eva, collab: { favorite: art(2) } })).toEqual({ kind: 'collab', art: art(2), today: false });
  });
});
