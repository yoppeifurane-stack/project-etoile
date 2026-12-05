/** T5-06: the French OS voices come France first; no voice and no files means no audio. */
import { describe, expect, it, vi } from 'vitest';
import { audioAvailable, frenchVoices, primeSpeech, voicesReady } from './speech.ts';

const voice = (name: string, lang: string, localService = true) => ({ name, lang, localService }) as SpeechSynthesisVoice;

describe('speech (T5-06)', () => {
  it('keeps French voices, fr-FR first', () => {
    const synth = { getVoices: () => [voice('Samantha', 'en-US'), voice('Amélie', 'fr-CA'), voice('Thomas', 'fr-FR'), voice('Kyoko', 'ja-JP')] };
    expect(frenchVoices(synth).map((v) => v.name)).toEqual(['Thomas', 'Amélie']);
  });
  it('no shipped files and no OS voice: no audio questions', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: false }));
    vi.stubGlobal('speechSynthesis', { getVoices: () => [voice('Samantha', 'en-US')] });
    expect(await audioAvailable()).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe('speech on the iPhone (T8-03)', () => {
  it('waits for the voices that come after start, but not past the limit', async () => {
    vi.useFakeTimers();
    let voices: SpeechSynthesisVoice[] = [];
    const listeners: (() => void)[] = [];
    const synth = {
      getVoices: () => voices,
      addEventListener: (_: string, f: () => void) => void listeners.push(f),
      removeEventListener: () => {},
    } as never;
    const ready = voicesReady(synth);
    voices = [voice('Thomas', 'fr-FR')];
    listeners.forEach((f) => f());
    expect((await ready).map((v) => v.name)).toEqual(['Thomas']);

    voices = [];
    const none = voicesReady(synth, 1500);
    vi.advanceTimersByTime(1500);
    expect(await none).toEqual([]);
    vi.useRealTimers();
  });
  it('the first gesture speaks an empty, silent utterance', () => {
    const spoken: { text: string; volume: number }[] = [];
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: false }));
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        volume = 1;
        text: string;
        constructor(text: string) {
          this.text = text;
        }
      },
    );
    primeSpeech({ getVoices: () => [voice('Thomas', 'fr-FR')], speak: (u: { text: string; volume: number }) => spoken.push(u) } as never);
    expect(spoken).toEqual([{ text: '', volume: 0 }]);
    vi.unstubAllGlobals();
  });
});
