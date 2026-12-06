/** T11-05: the points count up to their value; with less motion, the value at once. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { CountUp } from './CountUp.tsx';
import { Loading } from './Loading.tsx';

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset['motion'];
});

describe('CountUp (T11-05)', () => {
  it('rises from 0 to the value', async () => {
    const { container } = render(<CountUp to={3} ms={50} />);
    expect(container.textContent).toBe('0');
    await waitFor(() => expect(container.textContent).toBe('3'));
  });
  it('with less motion, the value at once; 0 is 0', () => {
    document.documentElement.dataset['motion'] = 'reduce';
    expect(render(<CountUp to={2.5} />).container.textContent).toBe('2.5');
    cleanup();
    expect(render(<CountUp to={0} />).container.textContent).toBe('0');
  });
  it('waiting is a status with what is made ready', () => {
    const { getByRole } = render(<Loading text="今日のカードを用意しています…" />);
    expect(getByRole('status').textContent).toBe('今日のカードを用意しています…');
  });
});
