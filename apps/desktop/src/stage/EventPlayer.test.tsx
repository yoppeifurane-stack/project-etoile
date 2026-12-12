/** T12-15: the event's look — the episode in gold, the log and auto buttons, the choices' marks. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { AUTO_MS, EventPlayer, effectMarks, outcomeLines } from './EventPlayer.tsx';
import { feltLog, resetFelt } from '../ui/feel.ts';
import type { EventOutcome } from '../ipc/protocol.ts';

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

  it('living together (ADR-029): the choice a heart, the outcome a line with a heart', () => {
    expect(effectMarks([{ type: 'LIVING_START' }])).toEqual([{ kind: 'bond', text: '一緒に暮らす' }]);
    expect(outcomeLines({ reply: [], refused: false, lines: [{ kind: 'LIVING', name: 'エヴァ', points: 0, level: 0, levelUp: false }] })).toEqual([
      { speaker: 'NARRATION', text: 'エヴァと一緒に暮らしはじめた。', reward: 'heart', feel: 'bond_level' },
    ]);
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

describe('what came of a choice (T19-06): integers and the tiers', () => {
  const outcome: EventOutcome = {
    reply: [],
    refused: false,
    lines: [
      { kind: 'AFFINITY', name: 'ソフィー', points: 2.5, level: 3, levelUp: true },
      { kind: 'MORALE', name: '', points: 1.4, level: 0, levelUp: false },
      { kind: 'KNACK', name: 'ソフィー', ability: 'ルートラン', points: 1, level: 1, levelUp: false, toNext: 1.6 },
      { kind: 'KNACK', name: 'ミオ', ability: 'タックル', points: 1, level: 2, levelUp: true },
    ],
  };
  it('the numbers are integers; a gain is small, a level is medium; no bracketed explanation', () => {
    const ls = outcomeLines(outcome);
    expect(ls.map((l) => l.feel)).toEqual(['bond_gain', 'bond_level', 'morale_gain', 'knack_gain', 'knack_level']);
    for (const l of ls) {
      expect(l.text).not.toMatch(/\d\.\d/);
      expect(l.text).not.toMatch(/[（(]/);
    }
    expect(ls[0]!.text).toContain('+3');
    expect(ls[3]!.text).toContain('あと2で Lv2');
  });
  it('a loss has no reward and no moment', () => {
    const [l] = outcomeLines({ reply: [], refused: false, lines: [{ kind: 'AFFINITY', name: 'ソフィー', points: -1, level: 2, levelUp: false }] });
    expect(l!.feel).toBeUndefined();
    expect(l!.reward).toBeUndefined();
  });
  it('each rise is felt once as its line comes, the level line in the medium tier', () => {
    resetFelt();
    render(<EventPlayer lines={outcomeLines(outcome)} busy={false} onClose={() => {}} />);
    expect(feltLog().map((f) => f.event)).toEqual(['bond_gain']);
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    expect(feltLog().map((f) => f.event)).toEqual(['bond_gain', 'bond_level']);
    expect(document.querySelector('.event-reward.tier-medium')).toBeTruthy();
  });
});
