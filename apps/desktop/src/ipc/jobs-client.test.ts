/** T10-01: a worker that fails to load or cannot read a message fails its jobs instead of hanging. */
import { describe, expect, it, vi } from 'vitest';
import { jobClient, WorkerBrokenError, type WorkerPort } from './jobs-client.ts';
import type { FromWorker, ToWorker } from './protocol.ts';

function fake() {
  const t = new EventTarget();
  const posted: ToWorker[] = [];
  const port = Object.assign(t, { postMessage: (m: ToWorker) => void posted.push(m) }) as unknown as WorkerPort;
  const answer = (data: FromWorker) => t.dispatchEvent(new MessageEvent('message', { data }));
  return { port, posted, t, answer };
}

describe('jobClient (T10-01)', () => {
  it('answers jobs as before', async () => {
    const f = fake();
    const c = jobClient(f.port);
    const p = c.run({ kind: 'roster' });
    f.answer({ type: 'jobDone', id: 1, result: { kind: 'roster' } as never });
    expect(await p).toEqual({ kind: 'roster' });
  });

  for (const type of ['error', 'messageerror'] as const)
    it(`${type}: the waiting jobs fail, later ones too, and the screen is told once`, async () => {
      const f = fake();
      const onBroken = vi.fn();
      const c = jobClient(f.port, onBroken);
      const a = c.run({ kind: 'roster' });
      const b = c.run({ kind: 'roster' });
      f.t.dispatchEvent(new Event(type));
      f.t.dispatchEvent(new Event(type));
      await expect(a).rejects.toBeInstanceOf(WorkerBrokenError);
      await expect(b).rejects.toBeInstanceOf(WorkerBrokenError);
      await expect(c.run({ kind: 'roster' })).rejects.toBeInstanceOf(WorkerBrokenError);
      expect(onBroken).toHaveBeenCalledTimes(1);
      expect(f.posted).toHaveLength(2);
    });
});
