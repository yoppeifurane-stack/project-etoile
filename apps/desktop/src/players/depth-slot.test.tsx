/** T11-02: a depth-chart slot shows the number and the name apart (docs/06 §4.2). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DepthChart } from './DepthChart.tsx';
import type { DepthData } from '../ipc/protocol.ts';

afterEach(cleanup);

const every = new Proxy({}, { get: () => 60 });
const data = {
  players: [{ id: 'p1', name: 'Alice Martin', jersey: 12, position: 'QB', ovr: 60, ovrAt: every, scoreAt: every, fit: every, returner: 50 }],
  depth: { QB: ['p1'] },
} as unknown as DepthData; // a chart with one slot filled is enough for the slot's look

describe('depth slot (T11-02)', () => {
  it('the number and the name are separate parts, so a narrow slot keeps the number', () => {
    const { container } = render(<DepthChart data={data} onAuto={async () => data.depth} onSave={async () => data} />);
    const slot = [...container.querySelectorAll('.slot-player')].find((s) => s.querySelector('.slot-num'));
    expect(slot?.querySelector('.slot-num')?.textContent).toBe('#12');
    expect(slot?.querySelector('.slot-name')?.textContent).toBe('A. Martin'); // the short name (T21-08)
  });
});
