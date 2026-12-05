/** T6-08: the character list and the profile (docs/06 §4.14). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { CharactersData } from '../ipc/protocol.ts';
import { Characters } from './Characters.tsx';

afterEach(cleanup);

const club = { abbr: 'LVE', name: 'Las Vegas Étoiles', colors: { primary: '#5b2a86', secondary: '#f2c14e' } };
const appearance = { hairColor: 'BLACK', hairStyle: 'STRAIGHT', hairLength: 'LONG', eyeColor: 'BROWN', skinTone: 3, build: 'ATHLETIC', features: [] } as unknown as NonNullable<CharactersData['generated'][number]['portrait']>['appearance'];
const profile = {
  birthday: '04-14',
  heightCm: 172,
  hometownJa: '仏リヨン',
  region: 'FR',
  speaksFrench: true,
  personalityJa: '上品だが、からかい好き。',
  hobbiesJa: ['カフェ巡り', '映画'],
  likesJa: ['カフェ・クレーム'],
  dislikesJa: ['急かされること'],
  backgroundJa: 'リヨン出身。',
  goalJa: '一番のレシーバーになる。',
  catchphraseJa: 'ほら、言ってみて？',
  storyJa: '言葉の壁。',
  looks: { hairJa: '栗色の巻き髪', eyesJa: '緑', vibeJa: 'すらりとした' },
  faceSheet: '',
};
const data: CharactersData = {
  userClub: club,
  unique: [
    { id: 'sophie', role: 'MAIN', nameJa: 'ソフィー・マルタン', nickname: 'ソフィー', club, position: 'WR', age: 23, playerId: 'P1', portrait: { seed: 1, appearance }, profile },
    { id: 'luana', role: 'RIVAL', nameJa: 'ルアナ・アルメイダ', nickname: 'ルアナ', club: { ...club, abbr: 'DAL', name: 'Dallas' }, position: 'S', age: 25, playerId: 'P2', portrait: { seed: 2, appearance }, profile: { ...profile, speaksFrench: false, rivalOf: 'ソフィー' } },
  ],
  generated: [{ playerId: 'P3', name: 'Jordan Young', position: 'QB', age: 21, region: 'US', portrait: { seed: 3, appearance } }],
};

describe('Characters (T6-08)', () => {
  it('the main characters on top, the rivals, the generated players; a profile and back', () => {
    render(<Characters data={data} album={{ characters: [] }} />);
    expect(screen.getByText('主要キャラ（1人）')).toBeTruthy();
    expect(screen.getByText('他球団の固有キャラ（1人）')).toBeTruthy();
    expect(screen.getByText('自チームの選手（1人）')).toBeTruthy();
    expect(screen.getByText('Jordan Young')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /ルアナ/ }));
    const p = screen.getByRole('region', { name: 'ルアナのプロフィール' });
    expect(p.textContent).toContain('4月14日');
    expect(p.textContent).toContain('ライバルソフィー');
    expect(p.textContent).not.toContain('学習パートナー');
    fireEvent.click(screen.getByRole('button', { name: '一覧に戻る' }));
    fireEvent.click(screen.getByRole('button', { name: /ソフィー/ }));
    expect(screen.getByRole('region', { name: 'ソフィーのプロフィール' }).textContent).toContain('学習パートナーになれる');
    fireEvent.click(screen.getByRole('button', { name: '一覧に戻る' }));
    fireEvent.click(screen.getByRole('tab', { name: 'アルバム・回想' }));
    expect(screen.getByRole('region', { name: 'アルバム' })).toBeTruthy();
  });
});

describe('the FACE SHEET (T7-17)', () => {
  it('a main character has one on her profile; saved with its id', () => {
    const saved: [string, string][] = [];
    render(<Characters data={data} album={{ characters: [] }} onFaceSheet={(id, text) => saved.push([id, text])} />);
    fireEvent.click(screen.getByRole('button', { name: /ソフィー/ }));
    const box = screen.getByRole('textbox', { name: 'FACE SHEET（顔の設定）' });
    const save = screen.getByRole('button', { name: '保存' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(box, { target: { value: 'soft oval face' } });
    fireEvent.click(save);
    expect(saved).toEqual([['sophie', 'soft oval face']]);
    fireEvent.click(screen.getByRole('button', { name: '一覧に戻る' }));
    fireEvent.click(screen.getByRole('button', { name: /ルアナ/ }));
    expect(screen.queryByRole('textbox', { name: 'FACE SHEET（顔の設定）' })).toBeNull();
  });
});
