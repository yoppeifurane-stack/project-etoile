/** The T3-01 skeleton screen with a stand-in worker. */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from './App.tsx';
import type { FromWorker, ToWorker } from './ipc/protocol.ts';

class FakeWorker extends EventTarget {
  posted: ToWorker[] = [];
  postMessage(m: ToWorker) {
    this.posted.push(m);
  }
  reply(m: FromWorker) {
    this.dispatchEvent(new MessageEvent('message', { data: m }));
  }
  terminate() {}
}

describe('App (T3-01)', () => {
  afterEach(cleanup);

  it('asks the worker for a demo match and shows the score and key plays', async () => {
    const w = new FakeWorker();
    render(<App makeWorker={() => w as unknown as Worker} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('PROJECT ÉTOILE');
    expect(screen.getByText('ブラウザで動いています（データベースなし）')).toBeTruthy();
    fireEvent.click(screen.getByRole('button'));
    expect(w.posted[0]).toMatchObject({ type: 'job', job: { kind: 'demoMatch' } });
    expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
    await act(async () =>
      w.reply({
        type: 'jobDone',
        id: w.posted[0]!.id,
        result: {
          home: 'A',
          away: 'B',
          homeScore: 24,
          awayScore: 17,
          plays: 150,
          lines: ['TD'],
          ms: 80,
        },
      }),
    );
    expect(screen.getByText('A 24 − 17 B')).toBeTruthy();
    expect(screen.getByText('TD')).toBeTruthy();
  });

  it('shows the worker’s error', async () => {
    const w = new FakeWorker();
    render(<App makeWorker={() => w as unknown as Worker} />);
    fireEvent.click(screen.getByRole('button'));
    await act(async () => w.reply({ type: 'jobFailed', id: w.posted[0]!.id, error: 'boom' }));
    expect(screen.getByRole('alert').textContent).toBe('エラー：boom');
  });
});
