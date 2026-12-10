/** T6-08: the character list and the profile (docs/06 §4.14). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { CharactersData } from '../ipc/protocol.ts';
import { ArtContext, memoryArtLibrary } from '../art/library.ts';
import { Characters } from './Characters.tsx';
import { staffTarget } from './Staff.tsx';
import { pickerValue } from '../ui/testControls.ts';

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
};
const data: CharactersData = {
  userClub: club,
  unique: [
    { id: 'sophie', role: 'MAIN', nameJa: 'ソフィー・マルタン', nickname: 'ソフィー', club, position: 'WR', age: 23, playerId: 'P1', portrait: { seed: 1, appearance }, profile },
    { id: 'luana', role: 'RIVAL', nameJa: 'ルアナ・アルメイダ', nickname: 'ルアナ', club: { ...club, abbr: 'DAL', name: 'Dallas' }, position: 'S', age: 25, playerId: 'P2', portrait: { seed: 2, appearance }, profile: { ...profile, speaksFrench: false, rivalOf: 'ソフィー' } },
  ],
  generated: [{ playerId: 'P3', name: 'Jordan Young', position: 'QB', age: 21, region: 'US', portrait: { seed: 3, appearance } }],
  relations: [],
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
    // Her facts as row cards (T12-16), no table: the label small, the value bold.
    expect(p.querySelector('table')).toBeNull();
    const facts = within(screen.getByRole('list', { name: 'ルアナの基本情報' })).getAllByRole('listitem');
    const birthday = facts.find((li) => li.querySelector('.character-fact-label')?.textContent === '誕生日')!;
    expect(birthday.querySelector('b')!.textContent).toBe('4月14日');
    fireEvent.click(screen.getByRole('button', { name: '一覧に戻る' }));
    fireEvent.click(screen.getByRole('button', { name: /ソフィー/ }));
    // Any main can be the learning partner (T12-07); French is only her language (T24-02).
    expect(screen.getByRole('region', { name: 'ソフィーのプロフィール' }).textContent).toContain('フランス語話せる');
    expect(screen.getByRole('region', { name: 'ソフィーのプロフィール' }).textContent).not.toContain('学習パートナー');
    fireEvent.click(screen.getByRole('button', { name: '一覧に戻る' }));
    fireEvent.click(screen.getByRole('tab', { name: 'アルバム・回想' }));
    expect(screen.getByRole('region', { name: 'アルバム' })).toBeTruthy();
  });
});

describe('the relation map (T22-02)', () => {
  const withTies: CharactersData = {
    ...data,
    unique: [
      { ...data.unique[0]!, affinity: 3 },
      { ...data.unique[0]!, id: 'mio', nameJa: 'ミオ', nickname: 'ミオ', playerId: 'P4', affinity: 1 },
      { ...data.unique[0]!, id: 'eva', nameJa: 'エヴァ', nickname: 'エヴァ', playerId: 'P5', affinity: 2 },
      data.unique[1]!,
    ],
    relations: [
      { a: 'eva', b: 'sophie', kind: 'CARE', note: '新人の頃から気にかける' },
      { a: 'sophie', b: 'mio', kind: 'FRIEND', note: 'カフェ仲間' },
    ],
  };
  it('a main has the button; the sheet lists her ties with kind and the GM affinity', () => {
    render(<Characters data={withTies} album={{ characters: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: /^ソフィー/ }));
    fireEvent.click(screen.getByRole('button', { name: '関係図' }));
    const sheet = screen.getByRole('dialog', { name: 'ソフィーの関係図' });
    expect(sheet.textContent).toContain('親密度 Lv3');
    const rows = within(sheet).getAllByRole('listitem');
    expect(rows.map((r) => r.querySelector('b')!.textContent)).toEqual(['ミオ', 'エヴァ']);
    expect(rows[0]!.textContent).toContain('仲良し');
    expect(rows[1]!.textContent).toContain('見守られている');
    expect(rows[1]!.textContent).toContain('親密度 Lv2');
  });
  it('a rival has no button', () => {
    render(<Characters data={withTies} album={{ characters: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: /ルアナ/ }));
    expect(screen.queryByRole('button', { name: '関係図' })).toBeNull();
  });
});

describe('no FACE SHEET (T16-02)', () => {
  it('a main character\'s profile has no FACE SHEET box', () => {
    render(<Characters data={data} album={{ characters: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: /ソフィー/ }));
    expect(screen.queryByRole('textbox', { name: 'FACE SHEET（顔の設定）' })).toBeNull();
  });
});

/** A made-up PNG header (w × h, RGBA): the in-memory library reads the header only. */
function png(w = 1200, h = 1600): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, d: number[]) => [...u32(d.length), ...[...type].map((c) => c.charCodeAt(0)), ...d, 0, 0, 0, 0];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]), ...chunk('IDAT', [0])]);
}
const file = (name: string, bytes: Uint8Array, time: number) => new File([bytes as Uint8Array<ArrayBuffer>], name, { lastModified: time });

describe('the staff: the assistant GM (T9-08)', () => {
  it('names go by the rule (helene / boyer / assistant), other names do not', () => {
    expect(staffTarget('helene_main.png')).toEqual({ slot: 'MAIN', variant: '' });
    expect(staffTarget('Hélène_main_smile.webp')).toEqual({ slot: 'MAIN', variant: 'SMILE' });
    expect(staffTarget('boyer_main_casual_smile.png')).toEqual({ slot: 'MAIN', variant: 'CASUAL.SMILE' });
    expect(staffTarget('assistant_stand_normal.png')).toEqual({ slot: 'STAND', variant: '' });
    expect(staffTarget('sophie_main.png')).toBeUndefined();
    expect(staffTarget('helene_main_dance.png')).toBeUndefined();
    expect(staffTarget('IMG_0001.png')).toBeUndefined();
  });

  it('her pictures: added by name and by shape, listed with their names, used for her face, taken off', async () => {
    const lib = memoryArtLibrary();
    render(
      <ArtContext.Provider value={lib}>
        <Characters data={data} album={{ characters: [] }} />
      </ArtContext.Provider>,
    );
    expect(screen.getByRole('heading', { name: 'スタッフ' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /エレーヌ/ }));
    const profile = screen.getByRole('region', { name: 'エレーヌのプロフィール' });
    expect(within(profile).getByText(/まだありません/)).toBeTruthy();
    // The generated portrait while she has no picture.
    expect(within(profile).getAllByRole('img', { name: 'エレーヌ・ボワイエ' })[0]!.getAttribute('src')).toMatch(/^data:image\/svg/);

    const input = screen.getByLabelText('画像を選ぶ（複数可）') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file('helene_main_smile.png', png(1200, 1601), 2), file('IMG_1.png', png(), 1)] } });
    const table = await screen.findByRole('list', { name: /割り当て/ });
    expect(pickerValue(/^helene_main_smile/, table)).toBe('メイン・表情：笑顔');
    expect(pickerValue(/^IMG_1/, table)).toBe('メイン');
    fireEvent.click(screen.getByRole('button', { name: /反映/ }));
    await screen.findByText('取り込んだ画像（2枚）');
    const presets = await lib.presets('assistant');
    expect(presets.map((p) => `${p.slot}:${p.variant}`)).toEqual(['CARD:', 'ICON:', 'MAIN:', 'MAIN:SMILE']);
    expect(screen.getByText('メイン')).toBeTruthy();
    expect(screen.getByText('メイン・表情：笑顔')).toBeTruthy();
    // The imported picture (a crop of it) in place of the generated portrait.
    await waitFor(() => expect(within(profile).getAllByRole('img', { name: 'エレーヌ・ボワイエ' })[0]!.tagName).toBe('SPAN'));

    fireEvent.click(screen.getByRole('button', { name: 'メイン・表情：笑顔を外す' }));
    await screen.findByText('取り込んだ画像（1枚）');
    fireEvent.click(screen.getByRole('button', { name: 'メインを外す' }));
    await screen.findByText('取り込んだ画像（0枚）');
    expect(await lib.presets('assistant')).toEqual([]);

    // No FACE SHEET and no prompt for her any more (T16-02).
    expect(screen.queryByRole('textbox', { name: 'FACE SHEET（顔の設定）' })).toBeNull();
  });

  it('her face frames: the editor opens on a new base picture and again from it; saved as her icon and card', async () => {
    const lib = memoryArtLibrary();
    render(
      <ArtContext.Provider value={lib}>
        <Characters data={data} album={{ characters: [] }} />
      </ArtContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /エレーヌ/ }));
    fireEvent.change(screen.getByLabelText('画像を選ぶ（複数可）'), { target: { files: [file('helene_main.png', png(), 1)] } });
    await screen.findByRole('list', { name: /割り当て/ });
    fireEvent.click(screen.getByRole('button', { name: /反映/ }));
    // Right after the base picture: the frames on it, with the previews.
    let editor = await screen.findByRole('region', { name: '顔の枠を直す' });
    expect(within(editor).getByText('案内とヘルプの顔')).toBeTruthy();
    const before = JSON.parse((await lib.presets('assistant')).find((p) => p.slot === 'CARD')!.cropJson!) as { y: number; h: number };
    fireEvent.click(within(editor).getByRole('radio', { name: 'カード（3:4）' }));
    fireEvent.keyDown(within(editor).getByRole('application'), { key: 'ArrowDown' });
    fireEvent.change(within(editor).getByRole('slider'), { target: { value: '50' } });
    fireEvent.click(within(editor).getByRole('button', { name: '保存' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: '顔の枠を直す' })).toBeNull());
    const after = await lib.presets('assistant');
    expect(after.map((p) => `${p.slot}:${p.variant}`)).toEqual(['CARD:', 'ICON:', 'MAIN:']);
    const card = JSON.parse(after.find((p) => p.slot === 'CARD')!.cropJson!) as { y: number; h: number };
    expect(card.h).not.toBeCloseTo(before.h, 3);
    expect(after.find((p) => p.slot === 'MAIN')!.cropJson).toBeNull();

    // Again from her picture: it starts from the saved card; 「やめる」 keeps it.
    fireEvent.click(screen.getByRole('button', { name: 'メインの顔の枠を直す' }));
    editor = await screen.findByRole('region', { name: '顔の枠を直す' });
    fireEvent.click(within(editor).getByRole('radio', { name: 'カード（3:4）' }));
    expect((within(editor).getByRole('slider') as HTMLInputElement).value).toBe('50');
    fireEvent.click(within(editor).getByRole('button', { name: 'やめる' }));
    expect(screen.queryByRole('region', { name: '顔の枠を直す' })).toBeNull();
  });
});
