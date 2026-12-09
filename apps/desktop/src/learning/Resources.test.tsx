/** T22-04: the resource screen — five counts, what each is for, how each grows on a tap. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Resources, resourceRows, type ResourceCounts } from './Resources.tsx';

afterEach(cleanup);

const counts: ResourceCounts = {
  topics: { held: 3, cap: 6, perTopic: 8, progress: 5 },
  points: 1234.5,
  etoiles: 7.9,
  tickets: { held: 2, points: 180, perTicket: 300 },
  knacks: { levels: 11, players: 4 },
};

describe('the resource screen (T22-04)', () => {
  it('five rows with whole numbers, in order', () => {
    expect(resourceRows(counts).map((r) => [r.id, r.count])).toEqual([
      ['topics', '3/6'],
      ['points', '1234'],
      ['etoiles', '7'],
      ['tickets', '2枚'],
      ['knacks', 'Lv11'],
    ]);
  });
  it('a row opens how it grows; the numbers from the config and the counts', async () => {
    render(<Resources load={async () => counts} onClose={() => {}} />);
    const list = await screen.findByRole('list', { name: '手持ち' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
    expect(document.body.textContent).not.toMatch(/\d\.\d/);
    const tickets = within(list).getByRole('button', { name: /依頼券/ });
    expect(tickets.getAttribute('data-feel')).not.toBeNull();
    fireEvent.click(tickets);
    expect(tickets.getAttribute('aria-expanded')).toBe('true');
    expect(list.textContent).toContain('学習で入ったポイント300ごとに1枚。ポイントを使っても減らない。次まであと120。');
    fireEvent.click(within(list).getByRole('button', { name: /話題/ }));
    expect(list.textContent).toContain('次まであと3問');
    expect(list.textContent).not.toContain('次まであと120');
  });
});
