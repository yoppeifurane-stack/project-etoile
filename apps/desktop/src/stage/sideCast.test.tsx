/** T22-01: the banter's others stand beside the speaker (docs/02 §17.8). */
import { describe, expect, it } from 'vitest';
import { eventSideCast } from './EventPlayer.tsx';

const who = (id: string) => ({ playerId: id, name: id, portrait: { seed: 1, appearance: {} } }) as never;
const event = { cast: { A: who('eva'), B: who('mio'), C: who('bree') } };

describe('the others on the stage (T22-01)', () => {
  it('shows the cast but the speaker, in the cast order', () => {
    expect(eventSideCast(event, 'B').map((c) => c.playerId)).toEqual(['eva', 'bree']);
    expect(eventSideCast(event, 'A').map((c) => c.playerId)).toEqual(['mio', 'bree']);
  });
  it('the narration and the GM stand A in front; one cast member has no others', () => {
    expect(eventSideCast(event, 'NARRATION').map((c) => c.playerId)).toEqual(['mio', 'bree']);
    expect(eventSideCast({ cast: { A: who('eva') } }, 'A')).toEqual([]);
  });
});
