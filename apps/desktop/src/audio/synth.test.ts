import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { EMPTY_MANIFEST, type Manifest } from '@etoile/assets';
import { AudioManager } from './manager.ts';
import { DEFAULT_VOLUMES } from './settings.ts';
import { JINGLE_SE, SE_JINGLE, SE_NAMES, SE_RECIPES, seLength } from './synth.ts';
import { AssetProvider } from '../scene/provider.ts';
import { SceneDirector, director } from '../scene/director.ts';
import { currentSe, playSe } from '../stage/audio.ts';
import { installAudio } from './index.ts';

/** A fake context that counts the oscillators started and their waves. */
function fake() {
  const started: string[] = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime(v: number) { this.value = v; }, cancelScheduledValues() {} });
  const ctx = {
    currentTime: 0,
    sampleRate: 8000,
    state: 'running',
    destination: {},
    createGain: () => ({ gain: param(), connect() {} }),
    createOscillator: () => ({ type: 'sine', frequency: param(), connect() {}, start() { started.push(this.type); }, stop() {} }),
    createBufferSource: () => ({ buffer: null, connect() {}, start() { started.push('noise'); }, stop() {} }),
    createBuffer: (_c: number, n: number) => ({ getChannelData: () => new Float32Array(n) }),
    createBiquadFilter: () => ({ type: '', frequency: param(), connect() {} }),
    resume: async () => {},
    suspend: async () => {},
  };
  return { ctx, started };
}

describe('the synthesized effects (T12-02, ADR-016)', () => {
  afterEach(() => vi.restoreAllMocks());
  it('every effect has short, quiet tones', () => {
    for (const n of SE_NAMES) {
      expect(SE_RECIPES[n].length).toBeGreaterThan(0);
      expect(seLength(n)).toBeLessThanOrEqual(1.5);
      for (const t of SE_RECIPES[n]) expect(t.gain).toBeLessThanOrEqual(0.5);
    }
    for (const se of Object.values(JINGLE_SE)) expect(SE_NAMES).toContain(se);
    for (const n of Object.keys(SE_JINGLE)) expect(SE_NAMES).toContain(n);
  });
  it('plays an effect after a gesture, not before, nor while hidden; muted goes to the master', () => {
    const { ctx, started } = fake();
    const m = new AudioManager({ context: () => ctx as never, volumes: { ...DEFAULT_VOLUMES, muted: true } });
    m.se('correct');
    expect(started).toEqual([]);
    m.unlock();
    m.se('correct');
    expect(started).toEqual(['sine', 'sine']);
    m.se('flip');
    expect(started.at(-1)).toBe('noise');
    m.setHidden(true);
    m.se('win');
    expect(started).toHaveLength(3);
    m.setHidden(false);
    m.se('click'); // the old name: a tap
    expect(started.at(-1)).toBe('triangle');
  });
  it('a jingle without a file is played by its effect; with a file, the file', () => {
    const e = (file: string) => ({ file, bytes: 1, seconds: 1 });
    const withFile: Manifest = { ...EMPTY_MANIFEST, jingle: { answer_correct: [e('jingle/answer_correct.mp3')] } };
    for (const [m, want] of [
      [EMPTY_MANIFEST, { jingles: [] as string[], ses: ['correct', 'wrong'] }],
      [withFile, { jingles: ['/a/jingle/answer_correct.mp3'], ses: ['wrong'] }],
    ] as const) {
      const d = new SceneDirector(new AssetProvider({ manifest: m, base: '/a/' }));
      const jingles: string[] = [];
      const ses: string[] = [];
      d.audio = { music: () => {}, jingle: (c) => jingles.push(c.url), se: (n) => ses.push(n) };
      d.cue('learning.answer', { verdict: 'CORRECT' });
      d.sound('wrong');
      expect({ jingles, ses }).toEqual(want);
    }
  });
  it('the same effect twice at once is one sound; every button taps, the main step decides', () => {
    const sound = vi.spyOn(director, 'sound').mockImplementation(() => {});
    playSe('up');
    playSe('up');
    expect(sound).toHaveBeenCalledTimes(1);
    installAudio(window);
    const b = document.createElement('button');
    b.className = 'primary';
    document.body.append(b);
    vi.spyOn(performance, 'now').mockReturnValue(1e9);
    fireEvent.click(b);
    expect(currentSe()).toBe('decide');
    b.className = '';
    b.setAttribute('data-se', 'cancel');
    vi.spyOn(performance, 'now').mockReturnValue(2e9);
    fireEvent.click(b);
    expect(currentSe()).toBe('cancel');
    b.remove();
  });
});
