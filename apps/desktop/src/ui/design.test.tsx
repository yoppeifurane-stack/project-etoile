import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Button, FilterChip, PageNav, Picker, Segmented, Toggle } from './controls.tsx';
import { MoraleBadge, StaminaGauge, StatRow, WeekBadge, WeekStrip } from './game.tsx';

afterEach(cleanup);

describe('the shared parts (T12-12, docs/06 「デザインの決まり」)', () => {
  it('the buttons are real buttons with their variant; the main one can carry the gold 「＞」', () => {
    render(
      <>
        <Button variant="primary" chevron>
          次へ
        </Button>
        <Button variant="gold">決定</Button>
      </>,
    );
    const main = screen.getByRole('button', { name: '次へ' });
    expect(main.classList.contains('primary')).toBe(true);
    expect(main.querySelector('.ds-chev')).toBeTruthy();
    expect(screen.getByRole('button', { name: '決定' }).classList.contains('gold')).toBe(true);
  });
  it('the switch is a radio group of buttons; the toggle a switch; the chip pressed', () => {
    const pick = vi.fn();
    const flip = vi.fn();
    render(
      <>
        <Segmented
          label="強さ"
          value="b"
          onChange={pick}
          options={[
            { id: 'a', label: '軽め' },
            { id: 'b', label: 'ふつう' },
          ]}
        />
        <Toggle checked={false} onChange={flip} label="効果音" />
        <FilterChip pressed onClick={() => {}}>
          全員
        </FilterChip>
      </>,
    );
    const group = screen.getByRole('radiogroup', { name: '強さ' });
    expect(within(group).getByRole('radio', { name: 'ふつう' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(group).getByRole('radio', { name: '軽め' }));
    expect(pick).toHaveBeenCalledWith('a');
    fireEvent.click(screen.getByRole('switch', { name: '効果音' }));
    expect(flip).toHaveBeenCalledWith(true);
    expect(screen.getByRole('button', { name: '全員' }).getAttribute('aria-pressed')).toBe('true');
  });
  it('the picker opens a sheet from below with every choice, and closes on a choice', () => {
    const change = vi.fn();
    render(
      <Picker
        label="並べ替え"
        value="ovr"
        onChange={change}
        options={[
          { id: 'ovr', label: 'OVR の高い順' },
          { id: 'age', label: '年齢の若い順' },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /並べ替え/ }));
    const sheet = screen.getByRole('dialog', { name: '並べ替え' });
    fireEvent.click(within(sheet).getByRole('radio', { name: '年齢の若い順' }));
    expect(change).toHaveBeenCalledWith('age');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('the week badge, the ten-step stamina gauge, the morale badge, the plan and the status row', () => {
    render(
      <>
        <WeekBadge week={12} />
        <StaminaGauge value={72} />
        <MoraleBadge level={4} />
        <WeekStrip
          days={[
            { label: '月', kind: 'practice', today: true },
            { label: '土', kind: 'game' },
          ]}
        />
        <StatRow label="スピード" value={84} rank="A" />
      </>,
    );
    expect(screen.getByRole('img', { name: '第12週' })).toBeTruthy();
    const gauge = screen.getByRole('meter', { name: '体力 72' });
    expect(gauge.querySelectorAll('.ds-stamina-steps .on')).toHaveLength(7);
    expect(screen.getByText('好調')).toBeTruthy();
    expect(document.querySelector('.ds-weekstrip [aria-current="date"]')!.textContent).toContain('月');
    expect(document.querySelector('.ds-weekstrip .kind-game')).toBeTruthy();
    expect(screen.getByLabelText('ランクA')).toBeTruthy();
  });
  it('the page buttons: back and on, and the count; nothing for one page', () => {
    const go = vi.fn();
    const { rerender } = render(<PageNav page={0} pages={6} onPage={go} />);
    expect(screen.getByText('1 / 6')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '次のページ' }));
    expect(go).toHaveBeenCalledWith(1);
    rerender(<PageNav page={0} pages={1} onPage={go} />);
    expect(document.querySelector('.ds-pagenav')).toBeNull();
  });
});
