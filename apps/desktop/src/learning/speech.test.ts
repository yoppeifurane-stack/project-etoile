/** T5-06: the French OS voices come France first; no voice and no files means no audio. */
import { describe, expect, it, vi } from 'vitest';
import { audioAvailable, frenchVoices } from './speech.ts';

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
