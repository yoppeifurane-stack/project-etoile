/** T10-05: the status parts — rank badge, six rows, condition, gauges, ▲▼, UP!, icons (ADR-015). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ConditionIcon, Delta, Gauge, RankBadge, RANKS, StatusRows, UpBurst } from './status.tsx';
import { Icon, ICONS, STAT_ICON } from './icons/index.ts';
import ratings from '../../../../content/ratings.json' with { type: 'json' };

afterEach(cleanup);

describe('the status parts (T10-05)', () => {
  it('the rank badge always shows its letter, coloured by class', () => {
    for (const r of RANKS) {
      const { container } = render(<RankBadge rank={r} size="lg" />);
      const b = container.querySelector('.rank')!;
      expect(b.textContent).toBe(r);
      expect(b.className).toContain(`rank-${r}`);
      expect(b.getAttribute('aria-label')).toBe(`ランク${r}`);
      cleanup();
    }
  });
  it('six rows: icon, name, bar, rank, value; what is being added; the changes', () => {
    const stats = [
      { key: 'SPEED', ja: '速さ', value: 72, rank: 'B' },
      { key: 'POWER', ja: '突破', value: 98, rank: 'S' },
    ];
    const { container } = render(<StatusRows stats={stats} adding={{ SPEED: 5, POWER: 10 }} changes={{ SPEED: 2, POWER: -1 }} />);
    const rows = container.querySelectorAll('.status-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.querySelector('.icon-speed')).toBeTruthy();
    expect(rows[0]!.querySelector('.status-name')!.textContent).toBe('速さ');
    expect((rows[0]!.querySelector('.status-fill') as HTMLElement).style.width).toBe('72%');
    expect((rows[0]!.querySelector('.status-adding') as HTMLElement).style.width).toBe('5%');
    // never past 100
    expect((rows[1]!.querySelector('.status-adding') as HTMLElement).style.width).toBe('2%');
    expect(rows[0]!.querySelector('.delta-up')!.textContent).toBe('▲+2');
    expect(rows[1]!.querySelector('.delta-down')!.textContent).toBe('▼−1');
  });
  it('▲▼ only for a change', () => {
    const { container } = render(<Delta n={0} />);
    expect(container.textContent).toBe('');
  });
  it('the condition: an arrow turned by level, the name read out', () => {
    const { container } = render(
      <>
        <ConditionIcon condition="GREAT" />
        <ConditionIcon condition="AWFUL" withText />
      </>,
    );
    expect(screen.getByRole('img', { name: '絶好調' })).toBeTruthy();
    expect(screen.getByRole('img', { name: '絶不調' })).toBeTruthy();
    const turns = [...container.querySelectorAll('g')].map((g) => g.getAttribute('transform'));
    expect(turns).toEqual(['rotate(0 12 12)', 'rotate(180 12 12)']);
    expect(container.querySelector('.condition-text')!.textContent).toBe('絶不調');
  });
  it('the gauges: fatigue worse when full, morale worse when empty', () => {
    render(
      <>
        <Gauge kind="fatigue" value={80.4} />
        <Gauge kind="morale" value={20} />
        <Gauge kind="morale" value={90} />
      </>,
    );
    const [f, m1, m2] = screen.getAllByRole('meter');
    expect(f!.getAttribute('aria-valuenow')).toBe('80');
    expect(f!.className).toContain('gauge-bad');
    expect(m1!.className).toContain('gauge-bad');
    expect(m2!.className).toContain('gauge-good');
    expect(m2!.getAttribute('aria-label')).toBe('士気 90');
  });
  it('UP!', () => {
    render(<UpBurst />);
    expect(screen.getByRole('status').textContent).toContain('UP!');
  });
  it('every display statistic has its own icon; an icon is decoration unless labelled', () => {
    const keys = new Set(Object.values(ratings.displayStats).flatMap((g) => g.map((s) => s.key)));
    for (const k of keys) expect(STAT_ICON[k], k).toBeTruthy();
    for (const name of Object.values(STAT_ICON)) expect(ICONS[name]).toBeTruthy();
    const { container } = render(
      <>
        <Icon name="star" />
        <Icon name="coin" label="お金" />
      </>,
    );
    expect(container.querySelector('.icon-star')!.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('img', { name: 'お金' })).toBeTruthy();
  });
});
