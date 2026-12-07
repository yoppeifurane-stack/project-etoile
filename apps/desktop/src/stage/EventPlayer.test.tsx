/** T12-15: the event's look — the episode in gold, the log and auto buttons, the choices' marks. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { AUTO_MS, EventPlayer, effectMarks } from './EventPlayer.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const lines = [
  { speaker: 'NARRATION', text: '夜の練習場。' },
  { speaker: 'sophie', name: 'ソフィー', text: 'GM、少しいい？' },
  { speaker: 'sophie', name: 'ソフィー', text: 'どっちがいいと思う？' },
];

describe('the event player (T12-15)', () => {
  it('marks a choice by its effects: a heart for affinity, a smile for morale, the rise for a knack; the size in a word', () => {
    expect(effectMarks([{ type: 'AFFINITY', size: 'M' }, { type: 'MORALE', size: 'S' }, { type: 'KNACK' }, { type: 'DATING' }])).toEqual([
      { kind: 'bond', text: '中' },
      { kind: 'morale', text: '小' },
      { kind: 'skill', text: 'コツ' },
      { kind: 'bond', text: '交際' },
    ]);
    expect(effectMarks(undefined)).toEqual([]);
  });

  it('the episode in gold beside the title; the speaker on a name tag; ▼ goes on; the choices with their marks', () => {
    const onChoose = vi.fn();
    render(
      <EventPlayer
        title="雨の日の約束"
        episode={3}
        lines={lines}
        choices={[
          { id: 'a', text: '一緒に走ろう', effects: [{ type: 'AFFINITY', size: 'L' }] },
          { id: 'b', text: '今日は休もう', effects: [{ type: 'MORALE', size: 'S' }] },
        ]}
        busy={false}
        onChoose={onChoose}
      />,
    );
    expect(screen.getByText('第3話').className).toContain('ds-goldmark');
    expect(screen.getByText('雨の日の約束')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    expect(document.querySelector('.event-speaker')!.textContent).toBe('ソフィー');
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    const first = screen.getByRole('button', { name: /一緒に走ろう/ });
    expect(first.querySelector('.ds-effect.kind-bond')!.textContent).toBe('大');
    expect(screen.getByRole('button', { name: /今日は休もう/ }).querySelector('.ds-effect.kind-morale')!.textContent).toBe('小');
    fireEvent.click(first);
    expect(onChoose).toHaveBeenCalledWith('a');
  });

  it('「ログ」 shows the lines read so far in a sheet', () => {
    render(<EventPlayer title="t" lines={lines} busy={false} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    fireEvent.click(screen.getByRole('button', { name: 'ログ' }));
    const sheet = screen.getByRole('dialog', { name: 'ログ' });
    expect(within(sheet).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['夜の練習場。', 'ソフィーGM、少しいい？']);
  });

  it('「オート」 goes on by itself and stops at the end', () => {
    vi.useFakeTimers();
    render(<EventPlayer title="t" lines={lines} busy={false} onClose={() => {}} />);
    const auto = screen.getByRole('button', { name: 'オート' });
    fireEvent.click(auto);
    expect(auto.getAttribute('aria-pressed')).toBe('true');
    act(() => vi.advanceTimersByTime(AUTO_MS));
    expect(screen.getByText('GM、少しいい？')).toBeTruthy();
    act(() => vi.advanceTimersByTime(AUTO_MS * 3));
    expect(screen.getByText('どっちがいいと思う？')).toBeTruthy();
    expect(screen.getByRole('button', { name: '閉じる' })).toBeTruthy();
  });

  it('a tap anywhere reads on (T12-17), not on a pressable part, and not twice right after a line comes', () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    render(
      <div>
        <p data-testid="plain">舞台</p>
        <EventPlayer title="t" lines={lines} busy={false} onClose={() => {}} />
      </div>,
    );
    expect(screen.getByText('夜の練習場。')).toBeTruthy();
    now += 300;
    fireEvent.click(screen.getByTestId('plain'));
    expect(screen.getByText('GM、少しいい？')).toBeTruthy();
    // Right after the line: the tap waits.
    now += 100;
    fireEvent.click(screen.getByTestId('plain'));
    expect(screen.getByText('GM、少しいい？')).toBeTruthy();
    // On a button (the log): not a reading tap.
    now += 300;
    fireEvent.click(screen.getByRole('button', { name: 'オート' }));
    fireEvent.click(screen.getByRole('button', { name: 'オート' }));
    expect(screen.getByText('GM、少しいい？')).toBeTruthy();
    fireEvent.click(document.querySelector('.event-bubble p')!);
    expect(screen.getByText('どっちがいいと思う？')).toBeTruthy();
    // At the last line a tap does not close it.
    now += 300;
    fireEvent.click(screen.getByTestId('plain'));
    expect(screen.getByRole('button', { name: '閉じる' })).toBeTruthy();
  });
});
