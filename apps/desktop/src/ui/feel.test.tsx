/** T18-01 (ADR-024, docs/06 §3.3): the feel of the moments, the shared controls' tap, the count and the ceremonies. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { FEEL_SYNTH } from '@etoile/content';
import { SE_NAMES } from '../audio/synth.ts';
import { director } from '../scene/director.ts';
import { setHapticBackend, hapticsAsked } from '../haptics.ts';
import { feel, feelTier, feltLog, resetFelt } from './feel.ts';
import { Button, CommandTile, Segmented } from './controls.tsx';
import { ChoiceButton } from './game.tsx';
import { Tabs } from './Tabs.tsx';
import { CountUp, countAt } from './CountUp.tsx';
import { Ceremony } from './Ceremony.tsx';

const setVolumes = (v: object) => localStorage.setItem('etoile.audio.v1', JSON.stringify(v));
const setPrefs = (v: object) => localStorage.setItem('etoile.a11y', JSON.stringify(v));

beforeEach(() => {
  localStorage.clear();
  resetFelt();
  setHapticBackend(async () => undefined);
  vi.spyOn(director, 'sound').mockImplementation(() => {});
  vi.spyOn(director, 'soundEvent').mockImplementation(() => {});
  vi.spyOn(performance, 'now').mockReturnValue(Math.random() * 1e9);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setHapticBackend(null);
  delete document.documentElement.dataset['motion'];
  localStorage.clear();
});

describe('feel (T18-01)', () => {
  it('the synthesized effects named in feel.json are the synth’s own', () => {
    expect([...FEEL_SYNTH].sort()).toEqual([...SE_NAMES].sort());
  });
  it('a moment plays its sound (an effect or a jingle event) and its haptic', () => {
    expect(feel('answer_correct')).toEqual({ event: 'answer_correct', sound: 'answer_correct', haptic: 'LIGHT' });
    expect(director.soundEvent).toHaveBeenCalledWith('answer_correct');
    expect(feel('points_gain').sound).toBe('point');
    expect(director.sound).toHaveBeenCalledWith('point');
    expect(hapticsAsked()).toEqual(['LIGHT', 'LIGHT']);
    // A wrong answer: the soft sound only, no haptic.
    expect(feel('answer_wrong').haptic).toBeNull();
  });
  it('muted: no sound, the haptic stays (its own setting)', () => {
    setVolumes({ muted: true });
    expect(feel('answer_correct')).toMatchObject({ sound: null, haptic: 'LIGHT' });
    expect(director.soundEvent).not.toHaveBeenCalled();
  });
  it('「タップの音」 off: the tap is silent, the other moments still sound', () => {
    setVolumes({ tap: false });
    expect(feel('tap').sound).toBeNull();
    expect(feel('decide').sound).toBeNull();
    expect(feel('answer_correct').sound).toBe('answer_correct');
  });
  it('「振動」 off: no haptic is asked for', () => {
    setPrefs({ vibrate: false });
    feel('chapter');
    expect(hapticsAsked()).toEqual([]);
  });
  it('the tiers come from the file', () => {
    expect(feelTier('answer_correct')).toBe('SMALL');
    expect(feelTier('rank_up')).toBe('MEDIUM');
    expect(feelTier('chapter')).toBe('BIG');
    expect(feelTier('art_unlock')).toBe('UNLOCK');
  });
});

describe('the shared controls feel their tap once (T18-01)', () => {
  const pressed = (el: Element) => {
    fireEvent.pointerDown(el);
    fireEvent.click(el, { detail: 1 });
    return feltLog().length;
  };
  it('a press: once at the pointerdown, not again at the click; the main button decides', () => {
    const { getByText } = render(
      <>
        <Button>ふつう</Button>
        <Button variant="primary">決める</Button>
      </>,
    );
    expect(pressed(getByText('ふつう'))).toBe(1);
    expect(pressed(getByText('決める'))).toBe(2);
    expect(feltLog().map((f) => f.event)).toEqual(['tap', 'decide']);
  });
  it('a key: once at the click (detail 0)', () => {
    const onClick = vi.fn();
    const { getByText } = render(<Button onClick={onClick}>キー</Button>);
    fireEvent.click(getByText('キー'), { detail: 0 });
    expect(feltLog()).toHaveLength(1);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
  it('a control that is off is never felt', () => {
    const { getByText } = render(
      <>
        <Button disabled>off</Button>
        <CommandTile icon="heart" label="tile" disabled />
      </>,
    );
    fireEvent.pointerDown(getByText('off'));
    fireEvent.pointerDown(getByText('tile'));
    expect(feltLog()).toHaveLength(0);
  });
  it('the tile, the choice, the tabs and the switch each feel once', () => {
    const { getByText } = render(
      <>
        <CommandTile icon="heart" label="tile" onClick={() => {}} />
        <ChoiceButton onClick={() => {}}>choice</ChoiceButton>
        <Tabs tabs={[{ id: 'a', label: 'tab' }]} value="a" onChange={() => {}} />
        <Segmented options={[{ id: 'x', label: 'seg' }]} value="x" onChange={() => {}} label="s" />
      </>,
    );
    for (const w of ['tile', 'choice', 'tab', 'seg']) pressed(getByText(w));
    expect(feltLog()).toHaveLength(4);
    expect(document.querySelectorAll('[data-feel]')).toHaveLength(4);
  });
  it('the main button is marked for the screen rules (data-primary)', () => {
    const { getByText } = render(<Button variant="primary">主</Button>);
    expect(getByText('主').closest('button')?.hasAttribute('data-primary')).toBe(true);
  });
});

describe('CountUp and Ceremony (T18-01)', () => {
  it('counts from before to after, exact at the end; 「動きを減らす」 the last value', () => {
    expect(countAt(10, 20, 0)).toBe(10);
    expect(countAt(10, 20, 1)).toBe(20);
    expect(countAt(10, 20, 0.5)).toBeGreaterThan(15);
    document.documentElement.dataset['motion'] = 'reduce';
    expect(render(<CountUp from={3} to={9} tier="MEDIUM" />).container.textContent).toBe('9');
  });
  it('each tier is shown its own way, its sound felt once', () => {
    const close = vi.fn();
    const small = render(<Ceremony event="points_gain" from={0} to={3} onClose={close} />);
    expect(small.container.querySelector('[data-tier="SMALL"]')?.textContent).toBe('＋3');
    small.unmount();
    const med = render(<Ceremony event="rank_up" title="ランクアップ" from={2} to={3} onClose={close} />);
    expect(med.getByRole('status').getAttribute('data-tier')).toBe('MEDIUM');
    med.unmount();
    const big = render(<Ceremony event="chapter" title="第2章" onClose={close} />);
    expect(big.getByRole('dialog').getAttribute('data-tier')).toBe('BIG');
    expect(big.container.querySelector('.fx-confetti')).not.toBeNull();
    fireEvent.click(big.getByRole('dialog'));
    expect(close).toHaveBeenCalled();
    big.unmount();
    const art = render(<Ceremony event="art_unlock" art="x.png" onClose={close} />);
    expect(art.getByRole('dialog').getAttribute('data-tier')).toBe('UNLOCK');
    expect(art.container.querySelector('img.fx-zoom')).not.toBeNull();
    expect(feltLog().map((f) => f.event)).toEqual(['points_gain', 'rank_up', 'chapter', 'art_unlock']);
  });
  it('small and medium close by themselves (they never stop the play)', () => {
    vi.useFakeTimers();
    const close = vi.fn();
    render(<Ceremony event="rank_up" from={1} to={2} onClose={close} />);
    act(() => vi.advanceTimersByTime(3000));
    expect(close).toHaveBeenCalled();
    vi.useRealTimers();
  });
  it('「動きを減らす」: no confetti, no zoom, no light', () => {
    document.documentElement.dataset['motion'] = 'reduce';
    const big = render(<Ceremony event="chapter" title="章" onClose={() => {}} />);
    expect(big.container.querySelector('.fx-confetti, .fx-shine')).toBeNull();
    big.unmount();
    const art = render(<Ceremony event="art_unlock" art="x.png" onClose={() => {}} />);
    expect(art.container.querySelector('.fx-zoom, .fx-shine')).toBeNull();
  });
});
