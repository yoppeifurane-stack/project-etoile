/** T21-04 (docs/12 §10.4): her voices for the home, the cut-in, the MVP and the win, in turn. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UserAssetRow } from '@etoile/assets';
import { director } from '../scene/director.ts';
import { audio } from './index.ts';
import { memoryArtLibrary } from '../art/library.ts';
import { hasVoice, playVoice } from './voice.ts';

const row = (key: string, number: number): UserAssetRow => ({ kind: 'voice', key, number, hash: `${key}${number}`, ext: 'ogg', bytes: 1, addedAt: '2026-12-01T00:00:00Z' }) as UserAssetRow;

afterEach(() => {
  vi.restoreAllMocks();
  director.provider.user = [];
  localStorage.clear();
});

describe('voice slots (T21-04)', () => {
  it('plays the slot in turn, nothing without a voice or for an unknown scene', () => {
    director.provider.user = [row('eva_win', 1), row('eva_win', 2), row('eva_home', 1)];
    const played: string[] = [];
    vi.spyOn(audio, 'voice').mockImplementation(((v: { file: string }) => void played.push(v.file)) as typeof audio.voice);
    const lib = memoryArtLibrary();
    expect(playVoice(lib, 'eva', 'win')).toBe(true);
    expect(playVoice(lib, 'eva', 'win')).toBe(true);
    expect(playVoice(lib, 'eva', 'win')).toBe(true);
    expect(played).toEqual(['eva_win1', 'eva_win2', 'eva_win1']);
    expect(playVoice(lib, 'eva', 'mvp')).toBe(false);
    expect(playVoice(lib, 'eva', 'act2')).toBe(false);
    expect(hasVoice('eva', 'home')).toBe(true);
    expect(hasVoice('eva', 'cutin')).toBe(false);
  });
});
