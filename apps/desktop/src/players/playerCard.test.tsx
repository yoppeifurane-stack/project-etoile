/** The player card's look (T7-03, docs/06 §3.1): a Legendary holder has the ÉTOILE frame. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { browserSaveStore } from '../save-slots/browser-store.ts';
import { runJob } from '../worker/jobs.ts';
import type { JobResult } from '../ipc/protocol.ts';
import { ArtContext, memoryArtLibrary } from '../art/library.ts';
import { PlayerCard } from './PlayerCard.tsx';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));

describe('the player card (T7-03)', () => {
  it('the ÉTOILE hologram frame for a Legendary holder only, the gold chip', async () => {
    const store = browserSaveStore(await initSqlJs({ locateFile: (f: string) => join(dist, f) }));
    await runJob(
      {
        kind: 'newGame',
        masterSeed: '20270301',
        difficulty: 'NORMAL',
        now: '2027-03-01T10:00:00Z',
      },
      store.executor,
    );
    const roster = (
      (await runJob({ kind: 'roster' }, store.executor)) as Extract<JobResult, { kind: 'roster' }>
    ).data;
    const plain = roster.players.find((p) => !p.abilities.some((a) => a.rarity === 'LEGENDARY'))!;
    const base = roster.players[0]!;
    const legend = {
      ...base,
      abilities: [
        { id: 'X', nameJa: '伝説', rarity: 'LEGENDARY', description: '' },
        ...base.abilities,
      ],
    } as typeof base;
    const lib = memoryArtLibrary();
    const a = render(
      <ArtContext.Provider value={lib}>
        <PlayerCard p={legend} club={roster.club} />
      </ArtContext.Provider>,
    );
    const card = a.container.querySelector('.player-card')!;
    expect(card.classList.contains('etoile-frame')).toBe(true);
    expect(card.querySelector('.etoile-mark')?.textContent).toBe('ÉTOILE');
    expect(card.querySelector('.ability-LEGENDARY')).toBeTruthy();
    a.unmount();
    const b = render(
      <ArtContext.Provider value={lib}>
        <PlayerCard p={plain} club={roster.club} />
      </ArtContext.Provider>,
    );
    expect(b.container.querySelector('.player-card')!.classList.contains('etoile-frame')).toBe(
      false,
    );
  });
});
