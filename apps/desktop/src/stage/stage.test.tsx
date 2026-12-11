/** T6-05: the stage (docs/06 §4.0). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { DashboardData, StageData } from '../ipc/protocol.ts';
import { Stage } from './Stage.tsx';
import { director } from '../scene/director.ts';
import { sceneBackground } from './background.ts';

afterEach(cleanup);

const calendar: StageData['calendar'] = {
  date: '2027-09-14',
  slot: 'NIGHT',
  weekday: 1,
  place: 'LVE',
  away: false,
  time: 'night',
  weather: 'rain',
  temperature: 18,
  year: 2027,
  turnCode: 'W1',
  phase: 'REGULAR',
  kind: 'OFF',
  actionSlot: true,
  nextTurn: '2027-09-20',
  passGameDays: false, pressQuestions: 1, skipGuide: false,
  game: { date: '2027-09-19', opponent: 'DEN', home: false, played: false, today: false },
};
const scene = { location: 'city', time: 'night', weather: 'rain', key: 'city.night.rain' } as const;
const appearance = { hairColor: 'BLACK', hairStyle: 'STRAIGHT', hairLength: 'LONG', eyeColor: 'BROWN', skinTone: 3, build: 'ATHLETIC', features: [] } as unknown as NonNullable<StageData['character']>['portrait']['appearance'];
const base: StageData = {
  calendar,
  scene,
  character: { id: 'sophie', playerId: '12', name: 'ソフィー', portrait: { seed: 7, appearance } },
  cash: 12.4,
  team: {
    ranks: [
      { key: 'OFF', value: 72, rank: 'B' },
      { key: 'DEF', value: 64, rank: 'C' },
      { key: 'KICK', value: 55, rank: 'D' },
      { key: 'DEPTH', value: 48, rank: 'E' },
      { key: 'TACTICS', value: 81, rank: 'A' },
    ],
    fatigue: 35,
    morale: 66,
    face: 4,
    daysToGame: 5,
  },
  notices: [
    { kind: 'INJURY', name: 'Mio Sato', weeks: 2 },
    { kind: 'CONTRACT', count: 3 },
  ],
  settings: { fanService: 1, romance: 1, display: 'FULL', difficulty: 'NORMAL', partners: 'MANY', delegate: { CONTRACTS: false, FA: false, DRAFT: false, PRACTICE: false, DEPTH: false } },
  outing: {
    partners: [
      { playerId: 'P12', name: 'ソフィー', position: 'WR', level: 2, unique: true, dating: true, portrait: { seed: 12, appearance: {} as never } },
      { playerId: 'P40', name: 'Dana Kim', position: 'CB', level: 1, unique: false, portrait: { seed: 40, appearance: {} as never } },
      { playerId: 'P41', name: 'Eve Lin', position: 'S', level: 1, unique: false, away: 'INJURED', portrait: { seed: 41, appearance: {} as never } },
    ],
    spots: [
      { id: 'cafe', name: 'カフェ', location: 'cafe' },
      { id: 'aquarium', name: '水族館', location: 'aquarium' },
    ],
  },
};
const dashboard = {
  year: 2027,
  turnCode: 'W1',
  user: { abbr: 'LVE', city: 'Las Vegas', nickname: 'Étoiles', colors: { primary: '#123456', secondary: '#abcdef' }, divisionName: 'West', wins: 2, losses: 0, ties: 0, place: 2, tsi: 70, players: 53 },
  division: [],
  canAdvance: false,
  awards: [],
  news: [],
} as unknown as DashboardData;

function show(data: StageData = base, outcome: Parameters<typeof Stage>[0]['outcome'] = null) {
  const h = { onAdvance: vi.fn(), onNextStop: vi.fn(), onWatch: vi.fn(), onOpen: vi.fn(), onAction: vi.fn(), onOuting: vi.fn(), onChoose: vi.fn(), onDismiss: vi.fn() };
  render(<Stage data={data} dashboard={dashboard} busy={false} outcome={outcome} {...h} />);
  return h;
}

describe('the stage (T6-05)', () => {
  it('the header, the notices, the character and her line, the commands of a night', () => {
    const h = show();
    const stage = screen.getByRole('region', { name: '舞台' });
    expect(stage.getAttribute('data-scene')).toBe('city.night.rain');
    expect(director.getSnapshot().scene).toBe('stage');
    expect(screen.getByText('9月14日（火）')).toBeTruthy();
    expect(stage.textContent).toContain('雨 18℃');
    expect(stage.textContent).toContain('2勝0敗 地区2位');
    // T10-09: the record in big numbers; the one main step big, with an icon; the others an icon and a word
    expect([...stage.querySelectorAll('.stage-record .big-num')].map((e) => e.textContent)).toEqual(['2', '0']);
    // T11-07: no turn code (O1・W1) in the record; the day's kind says it in words.
    expect(stage.querySelector('.stage-record')!.textContent).toBe('2勝0敗 地区2位');
    const main = screen.getByRole('button', { name: /次の予定へ/ });
    expect(main.classList.contains('stage-main')).toBe(true);
    expect(main.querySelector('svg.icon')).toBeTruthy();
    // T12-03: the days to the game big, the team at the side (five ranks, the fatigue, the morale's face).
    expect(stage.querySelector('.home-countdown .big-num')!.textContent).toBe('5');
    expect(stage.querySelector('.home-countdown')!.getAttribute('aria-label')).toContain('vs DEN（アウェイ）あと5日');
    // T12-17: no ranks and no contracts on the home (the team's state and the contracts screen tell them).
    expect(stage.querySelector('.home-rank')).toBeNull();
    expect(stage.textContent).not.toContain('契約：');
    // T25-01: one header — the date and the phase; the next game and the record; the stamina (100 − the
    // fatigue) and the morale as a chip; the week's plan in it (this week has a game).
    const head = stage.querySelector('.home-head')!;
    expect(head.querySelector('.home-phase')!.textContent).toBe('第1週');
    expect(head.querySelector('.stage-record')).toBeTruthy();
    expect(head.querySelector('.home-status [role=meter]')!.getAttribute('aria-valuenow')).toBe('65');
    expect(head.querySelector('.home-status')!.textContent).toBe('体力 65好調');
    expect(head.querySelectorAll('.ds-weekstrip li')).toHaveLength(7);
    // The record off the picture.
    expect(stage.querySelector('.stage-middle .stage-record')).toBeNull();
    // T25-01: four tiles in one row — talk, coaching, going out, French; no 「経営」 and no 「休む」 tile.
    expect([...stage.querySelectorAll('.stage-commands .ds-tile .ds-tile-label')].map((e) => e.textContent)).toEqual(['会話', '自主トレ指導', '出かける', 'フランス語']);
    expect(screen.queryByRole('button', { name: 'チーム' })).toBeNull();
    expect(stage.textContent).toContain('資金 $12.4M');
    expect(screen.getByRole('img', { name: 'ソフィー' })).toBeTruthy();
    expect(screen.getByRole('log').querySelector('.ds-nametag')!.textContent).toContain('ソフィー');
    expect(screen.getByRole('log').querySelector('.ds-bubble')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /負傷：Mio Sato（2週）/ }));
    expect(h.onOpen).toHaveBeenLastCalledWith('ROSTER');
    fireEvent.click(screen.getByRole('button', { name: /^会話( |$)/ }));
    expect(h.onAction).toHaveBeenLastCalledWith('TALK');
    // 「休む」 beside the main button, small and secondary (T25-01).
    const rest = screen.getByRole('button', { name: '休む' });
    expect(rest.closest('.home-steps')).toBeTruthy();
    expect(rest.hasAttribute('data-primary')).toBe(false);
    fireEvent.click(rest);
    expect(h.onAdvance).toHaveBeenLastCalledWith('REST');
    expect(screen.queryByRole('button', { name: '次へ' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'フランス語' }));
    expect(h.onOpen).toHaveBeenLastCalledWith('VOCABULARY');
    // 「経営」 is under 「他」 (the full menu's 「契約」), not on the home.
    expect(screen.queryByRole('button', { name: '経営' })).toBeNull();
    // The stamina and morale band opens the team's state (its ranks there).
    fireEvent.click(screen.getByRole('button', { name: 'チームの状況' }));
    expect(h.onOpen).toHaveBeenLastCalledWith('DASHBOARD_DETAIL');
    fireEvent.click(screen.getByRole('button', { name: /次の予定へ/ }));
    expect(h.onNextStop).toHaveBeenCalled();
  });
  it('without her picture she stands in her own light with her name on a plate, not in the team square (T11-03)', () => {
    show();
    const img = screen.getByRole('img', { name: 'ソフィー' }) as HTMLImageElement;
    const showcase = img.closest('.showcase') as HTMLElement;
    expect(showcase).toBeTruthy();
    expect(showcase.style.getPropertyValue('--accent')).toMatch(/^#[0-9a-f]{6}$/);
    expect(showcase.querySelector('.showcase-plate')!.textContent).toBe('ソフィー');
    expect(decodeURIComponent(img.src)).not.toContain('url(#bg)');
  });
  it('「絵だけ見る」 hides the rest; a tap brings it back', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: '絵だけ見る' }));
    expect(screen.queryByRole('log')).toBeNull();
    expect(screen.queryByRole('button', { name: /^会話( |$)/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '表示を戻す' }));
    expect(screen.getByRole('log')).toBeTruthy();
  });
  it('a game day without anyone on the stage: the narration, a plain day on, 「観戦する」', () => {
    const h = show({
      settings: { fanService: 1, romance: 1, display: 'FULL', difficulty: 'NORMAL', partners: 'MANY', delegate: { CONTRACTS: false, FA: false, DRAFT: false, PRACTICE: false, DEPTH: false } },
      cash: 1,
      calendar: { ...calendar, slot: 'DAY', kind: 'GAME', actionSlot: false, weekday: 6, date: '2027-09-19', time: 'day', game: { ...calendar.game!, date: '2027-09-19', today: true } },
      scene: { location: 'stadium', time: 'day', weather: 'clear', key: 'stadium.day.clear' },
      notices: [],
    });
    expect(screen.getByRole('log').textContent).toBe('スタジアムの照明がフィールドを照らしている。');
    expect(screen.getByText('通知はありません')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^会話( |$)/ })).toBeNull();
    // Out of an action slot 「次へ」 is where 「休む」 was, beside the main button (T25-01); French alone.
    const next = screen.getByRole('button', { name: '次へ' });
    expect(next.closest('.home-steps')).toBeTruthy();
    expect([...document.querySelectorAll('.stage-commands .ds-tile .ds-tile-label')].map((e) => e.textContent)).toEqual(['フランス語']);
    fireEvent.click(next);
    expect(h.onAdvance).toHaveBeenLastCalledWith();
    // 「観戦する」 needs the dashboard's game of this turn.
    expect(screen.queryByRole('button', { name: /観戦する/ })).toBeNull();
  });
  it('the background: a gradient by the place, the time and the sky; the picture the director chose', () => {
    expect(sceneBackground(scene)).toContain('linear-gradient(180deg');
    expect(sceneBackground(scene, '/assets/bg/city_night_rain.webp')).toBe('url("/assets/bg/city_night_rain.webp") center / cover');
  });
  it('the home without a picture: the team’s dark ground, not the place’s pale gradient (T25-01)', () => {
    const ground = sceneBackground(scene, undefined, '#c8102e', 'cover', 'team');
    expect(ground).toContain('#c8102e59');
    expect(ground).toContain('#1a1430');
    expect(ground).not.toContain('#b9cfe8');
    // A picture still wins.
    expect(sceneBackground(scene, '/a.webp', '#c8102e', 'cover', 'team')).toBe('url("/a.webp") center / cover');
  });
});

describe('an outing (T6-10)', () => {
  it('its own screen of picture cards (T12-17): whom (hearts, the lovers, dark when she cannot go), then where; 「戻る」; romance 0 still 「出かける」', () => {
    const h = show();
    fireEvent.click(screen.getByRole('button', { name: /^出かける( |$)/ }));
    const pick = screen.getByRole('region', { name: '誰を誘う？' });
    // the home steps aside: its commands are gone
    expect(screen.queryByRole('button', { name: '休む' })).toBeNull();
    const cards = [...pick.querySelectorAll('.outing-card')] as HTMLButtonElement[];
    expect(cards.map((c) => c.getAttribute('aria-label'))).toEqual(['ソフィー・WR・Lv2・恋人', 'Dana Kim・CB・Lv1', 'Eve Lin・S・Lv1・けが']);
    expect(cards[0]!.classList.contains('main')).toBe(true);
    expect(cards[0]!.querySelector('.outing-lover')).toBeTruthy();
    expect(cards[0]!.querySelector('.ds-bond-badge')!.textContent).toBe('2'); // one heart and the level (T16-03)
    expect(cards[2]!.disabled).toBe(true);
    expect(cards[2]!.classList.contains('away')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Dana Kim/ }));
    const where = screen.getByRole('region', { name: 'どこへ行く？' });
    expect(where.querySelectorAll('.outing-spot')).toHaveLength(2);
    // Each spot with what it brings (T25-01; no topics' gate here, so no topic cost).
    expect([...where.querySelectorAll('.outing-spot-pv')].map((e) => e.textContent)).toEqual(['親密度 中', '親密度 中']);
    fireEvent.click(within(where).getByRole('button', { name: /戻る/ }));
    expect(screen.getByRole('region', { name: '誰を誘う？' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Dana Kim/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Dana Kimと水族館へ' }));
    expect(h.onOuting).toHaveBeenLastCalledWith('P40', 'aquarium');
    // back on the home
    expect(screen.getByRole('button', { name: '休む' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^出かける( |$)/ }));
    fireEvent.click(screen.getByRole('button', { name: /戻る/ }));
    expect(screen.getByRole('button', { name: '休む' })).toBeTruthy();
    cleanup();
    show({ ...base, settings: { fanService: 0, romance: 0, display: 'FULL', difficulty: 'NORMAL', partners: 'MANY', delegate: { CONTRACTS: false, FA: false, DRAFT: false, PRACTICE: false, DEPTH: false } } });
    expect(screen.getByRole('button', { name: /^出かける( |$)/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^お出かけ( |$)/ })).toBeNull();
  });
  it("an outing's outcome is shown at the spot", () => {
    show(base, { cast: {}, place: 'aquarium', outcome: { reply: [{ speaker: 'A', name: 'Dana Kim', text: '水族館、楽しかった！' }], refused: false, lines: [] } });
    expect(screen.getByRole('region', { name: '舞台' }).getAttribute('data-scene')).toBe('aquarium.night.rain');
  });
});

describe('the least character layer (T6-12)', () => {
  it('only the session among the actions: two tiles, coaching and French (T25-01)', () => {
    show({ ...base, character: undefined as never, settings: { fanService: 0, romance: 0, display: 'MINIMAL', difficulty: 'NORMAL', partners: 'MANY', delegate: { CONTRACTS: false, FA: false, DRAFT: false, PRACTICE: false, DEPTH: false } } });
    expect(screen.queryByRole('button', { name: /^会話( |$)/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /出かける|外出|お出かけ/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^自主トレ指導( |$)/ })).toBeTruthy();
    expect([...document.querySelectorAll('.stage-commands .ds-tile .ds-tile-label')].map((e) => e.textContent)).toEqual(['自主トレ指導', 'フランス語']);
  });
});

describe('an event on the stage (T6-09)', () => {
  const cast = { A: { playerId: 'P1', name: 'ソフィー', portrait: base.character!.portrait } };
  const event = {
    id: 'e',
    title: 'ソフィーの手帳',
    kind: 'STORY',
    cast,
    scenes: [
      { speaker: 'NARRATION', text: '手帳に何か書いている。' },
      { speaker: 'A', name: 'ソフィー', text: '笑わないでくださいね。' },
    ],
    choices: [
      { id: 'respect', text: 'それが強さなんだな' },
      { id: 'peek', text: '少し見せてくれる？' },
    ],
  };
  it('the lines one by one, then the choices; the day waits', () => {
    const h = show({ ...base, event });
    expect(screen.getByRole('log').textContent).toContain('手帳に何か書いている。');
    expect(screen.getByRole('button', { name: /^会話( |$)/ })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: /次の予定へ/ })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: /次へ/ }));
    expect(screen.getByRole('log').textContent).toContain('ソフィー');
    expect(screen.getByRole('log').textContent).toContain('笑わないでくださいね。');
    fireEvent.click(screen.getByRole('button', { name: /少し見せてくれる/ }));
    expect(h.onChoose).toHaveBeenLastCalledWith('peek');
  });
  it('what came of it: the reply, the affinity and the level, then dismissed', () => {
    const h = show(base, {
      cast,
      outcome: {
        reply: [{ speaker: 'A', name: 'ソフィー', text: 'GMだけ、ですよ。' }],
        refused: false,
        lines: [{ kind: 'AFFINITY', name: 'ソフィー', points: 8, level: 2, levelUp: true }],
      },
    });
    expect(screen.getByRole('log').textContent).toContain('GMだけ、ですよ。');
    fireEvent.click(screen.getByRole('button', { name: /次へ/ }));
    expect(screen.getByRole('log').textContent).toContain('ソフィーの親密度 +8');
    // T11-11: a reward with its mark (a heart for affinity, a star for the level).
    expect(screen.getByRole('log').querySelector('.event-reward-mark.heart')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /次へ/ }));
    expect(screen.getByRole('log').textContent).toContain('Lv2');
    expect(screen.getByRole('log').querySelector('.event-reward-mark.star')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }));
    expect(h.onDismiss).toHaveBeenCalled();
  });
});

describe('the keys on the stage (T9-07)', () => {
  const cast = { A: { playerId: 'P1', name: 'ソフィー', portrait: base.character!.portrait } };
  const event = {
    id: 'e',
    title: 't',
    kind: 'STORY',
    cast,
    scenes: [
      { speaker: 'NARRATION', text: '一行目。' },
      { speaker: 'A', name: 'ソフィー', text: '二行目。' },
    ],
    choices: [
      { id: 'one', text: 'ひとつ目' },
      { id: 'two', text: 'ふたつ目' },
    ],
  };
  const key = (k: string, target: Element | Document = document.body) => fireEvent.keyDown(target, { key: k });
  afterEach(() => localStorage.clear());

  it('Enter and Space read on; a number chooses; the day never moves', () => {
    const h = show({ ...base, event });
    key('Enter');
    expect(screen.getByRole('log').textContent).toContain('二行目。');
    key('Enter');
    expect(h.onChoose).not.toHaveBeenCalled();
    key('2');
    expect(h.onChoose).toHaveBeenLastCalledWith('two');
    expect(h.onAdvance).not.toHaveBeenCalled();
  });
  it('↑↓ move among the choices, then Enter on the focused one chooses it', () => {
    const h = show({ ...base, event });
    key(' ');
    key('ArrowDown');
    key('ArrowDown', document.activeElement!);
    expect(document.activeElement?.textContent).toContain('ふたつ目');
    // the focused button takes Enter itself (the browser clicks it)
    key('Enter', document.activeElement!);
    expect(h.onChoose).not.toHaveBeenCalled();
    fireEvent.click(document.activeElement!);
    expect(h.onChoose).toHaveBeenLastCalledWith('two');
  });
  it('what came of it closes with Enter', () => {
    const h = show(base, { cast, outcome: { reply: [{ speaker: 'A', name: 'ソフィー', text: 'うん。' }], refused: false, lines: [] } });
    key('Enter');
    expect(h.onDismiss).toHaveBeenCalled();
  });
  it('the plain stage: Enter does not move the day unless the setting says so', () => {
    let h = show();
    key('Enter');
    key(' ');
    expect(h.onAdvance).not.toHaveBeenCalled();
    cleanup();
    localStorage.setItem('etoile.a11y', JSON.stringify({ stageEnter: true }));
    h = show();
    key('Enter');
    expect(h.onAdvance).toHaveBeenLastCalledWith('REST');
  });
  it('in a text box Enter is the box\'s own', () => {
    localStorage.setItem('etoile.a11y', JSON.stringify({ stageEnter: true }));
    const h = show();
    const input = document.createElement('input');
    document.body.appendChild(input);
    key('Enter', input);
    expect(h.onAdvance).not.toHaveBeenCalled();
    input.remove();
  });
  it('the outing: a number picks whom, Esc goes back', () => {
    const h = show();
    fireEvent.click(screen.getByRole('button', { name: /^出かける( |$)/ }));
    key('2');
    expect(screen.getByText('どこへ行く？')).toBeTruthy();
    key('Escape');
    expect(screen.getByText('誰を誘う？')).toBeTruthy();
    key('1');
    key('1');
    expect(h.onOuting).toHaveBeenLastCalledWith('P12', 'cafe');
  });
});

describe('the first hour (T22-05)', () => {
  const topic = { topicId: 1, earnedAt: '2027-01-05T09:00:00.000Z', genre: null, words: [] } as never;
  const h = () => ({ onAdvance: vi.fn(), onNextStop: vi.fn(), onWatch: vi.fn(), onOpen: vi.fn(), onAction: vi.fn(), onOuting: vi.fn(), onChoose: vi.fn(), onDismiss: vi.fn() });
  const tiles = () => [...document.querySelectorAll<HTMLButtonElement>('.stage-commands .ds-tile')];
  it('the talk first: the recommendation leads; the tiles all white and tappable (T25-01: no quiet grey)', () => {
    const near = { ...base, character: { ...base.character!, level: 1, points: 0 }, firstHour: { opening: true, talked: false, outing: false } };
    const hs = h();
    render(<Stage data={near} dashboard={dashboard} busy={false} outcome={null} {...hs} studied={false} topics={{ state: { held: [topic], progress: 0, perTopic: 8, cap: 6 }, need: (_a, go) => go(), cardsLeft: 20 }} />);
    const rec = screen.getByRole('button', { name: 'ソフィーと話す' });
    expect(rec.textContent).toContain('まずはソフィーと話してみましょう。');
    expect(tiles().some((b) => b.classList.contains('quiet'))).toBe(false);
    expect(tiles().every((b) => !b.disabled)).toBe(true);
    const french = tiles().find((b) => b.querySelector('.ds-tile-label')!.textContent === 'フランス語')!;
    fireEvent.click(french);
    expect(hs.onOpen).toHaveBeenLastCalledWith('VOCABULARY');
  });
  it('then the study; only a tile that cannot be pressed is grey (disabled), for its own reason', () => {
    const talked = { ...base, firstHour: { opening: true, talked: true, outing: false } };
    render(<Stage data={talked} dashboard={dashboard} busy={false} outcome={null} {...h()} studied={false} topics={{ state: { held: [], progress: 0, perTopic: 8, cap: 6 }, need: (_a, go) => go(), cardsLeft: 20 }} />);
    expect(document.querySelector('.home-rec')!.textContent).toContain('3分のコースで、最初の単語を覚えましょう。');
    expect(tiles().some((b) => b.classList.contains('quiet'))).toBe(false);
    cleanup();
    // No one to take out and no intimate spot: 「出かける」 cannot be pressed — the one grey tile.
    render(<Stage data={{ ...base, outing: { partners: [], spots: base.outing!.spots } }} dashboard={dashboard} busy={false} outcome={null} {...h()} studied={false} topics={{ state: { held: [], progress: 0, perTopic: 8, cap: 6 }, need: (_a, go) => go(), cardsLeft: 20 }} />);
    expect(tiles().filter((b) => b.disabled).map((b) => b.querySelector('.ds-tile-label')!.textContent)).toEqual(['出かける']);
  });
});

describe('the study day preview (T23-03)', () => {
  const h = () => ({ onAdvance: vi.fn(), onNextStop: vi.fn(), onWatch: vi.fn(), onOpen: vi.fn(), onAction: vi.fn(), onOuting: vi.fn(), onChoose: vi.fn(), onDismiss: vi.fn() });
  const studyDay = { cards: 27, newWords: 5, reviews: 22, points: 72 };
  it('the French tile and recommendation ④ tell one day of study: new words, reviews, the points', () => {
    expect(base.calendar.actionSlot).toBe(true);
    render(<Stage data={base} dashboard={dashboard} busy={false} outcome={null} {...h()} topics={{ state: { held: [], progress: 0, perTopic: 8, cap: 6 }, need: (_a, go) => go(), cardsLeft: 27, studyDay }} />);
    const french = [...document.querySelectorAll<HTMLButtonElement>('.stage-commands .ds-tile')].find((b) => b.querySelector('.ds-tile-label')!.textContent === 'フランス語')!;
    // T25-01: 「1日使う」 and the counts under the word (short to fit a phone's tile, T23-05), a gold rim;
    // the whole line is on the recommendation.
    expect([...french.querySelectorAll('.ds-tile-note')].map((e) => e.textContent!.trim())).toEqual(['1日使う', '新5・復習22']);
    expect(french.classList.contains('rim-gold')).toBe(true);
    const rec = document.querySelector('.home-rec')!;
    expect(rec.getAttribute('data-rec')).toBe('STUDY');
    expect(rec.textContent).toContain('1日 · 新しい語 5 · 復習 22 · ＋約72');
  });
  it('out of an action slot, or no card today: no preview', () => {
    const away = { ...base, calendar: { ...base.calendar, actionSlot: false } };
    render(<Stage data={away} dashboard={dashboard} busy={false} outcome={null} {...h()} topics={{ state: { held: [], progress: 0, perTopic: 8, cap: 6 }, need: (_a, go) => go(), cardsLeft: 27, studyDay }} />);
    expect(document.body.textContent).not.toContain('1日 · 新しい語');
    expect(document.body.textContent).not.toContain('新5・復習22');
    cleanup();
    render(<Stage data={base} dashboard={dashboard} busy={false} outcome={null} {...h()} topics={{ state: { held: [], progress: 0, perTopic: 8, cap: 6 }, need: (_a, go) => go(), cardsLeft: 0, studyDay: { ...studyDay, cards: 0 } }} />);
    expect(document.body.textContent).not.toContain('1日 · 新しい語');
    // None left today: 「今日の分は終わり」, still pressable (the learning screen).
    const french = screen.getByRole('button', { name: /^フランス語/ }) as HTMLButtonElement;
    expect(french.querySelector('.ds-tile-note')!.textContent).toBe('今日の分は終わり');
    expect(french.disabled).toBe(false);
  });
});

describe('the resource screen from the topic count (T22-04)', () => {
  it('the count is a button; it opens the sheet with the five rows', async () => {
    const h = { onAdvance: vi.fn(), onNextStop: vi.fn(), onWatch: vi.fn(), onOpen: vi.fn(), onAction: vi.fn(), onOuting: vi.fn(), onChoose: vi.fn(), onDismiss: vi.fn() };
    const resources = vi.fn(async () => ({ topics: { held: 0, cap: 6, perTopic: 10, progress: 4 }, points: 10, etoiles: 0, tickets: { held: 0, points: 0, perTicket: 300 }, knacks: { levels: 0, players: 0 } }));
    render(<Stage data={base} dashboard={dashboard} busy={false} outcome={null} {...h} topics={{ state: { held: [], progress: 4, perTopic: 10, cap: 6 }, need: vi.fn(), resources }} />);
    fireEvent.click(screen.getByRole('button', { name: /^話題 0/ }));
    const sheet = await screen.findByRole('dialog', { name: '手持ち' });
    expect(await within(sheet).findAllByRole('listitem')).toHaveLength(5);
    expect(resources).toHaveBeenCalledTimes(1);
  });
});

describe('the actions need topics (T15-02, ADR-021)', () => {
  const topic = { topicId: 1, earnedAt: '2027-01-05T09:00:00.000Z', genre: null, words: [] } as never;
  const withTopics = (held: number) => {
    const need = vi.fn((_: string, go: () => void) => (held >= ({ TALK: 1, COACHING: 1, OUTING: 2, VENUE: 3 } as Record<string, number>)[_]! ? go() : undefined));
    const h = { onAdvance: vi.fn(), onNextStop: vi.fn(), onWatch: vi.fn(), onOpen: vi.fn(), onAction: vi.fn(), onOuting: vi.fn(), onChoose: vi.fn(), onDismiss: vi.fn() };
    render(<Stage data={base} dashboard={dashboard} busy={false} outcome={null} {...h} topics={{ state: { held: Array(held).fill(topic), progress: 4, perTopic: 10, cap: 6 }, need }} />);
    return { h, need };
  };

  it('the count on the home, each action with its cost', () => {
    withTopics(1);
    const count = screen.getByRole('img', { name: '話題 1（次の話題まであと 6 問）' });
    // T25-01: a chip in the header in words, no genres and no bar.
    expect(count.textContent).toBe('話題 1 · あと6問');
    expect(count.closest('.home-head')).toBeTruthy();
    expect(screen.getByRole('button', { name: /会話.*話題 1/ })).toBeTruthy();
    // The intimate spots locked (fan service 1): 「出かける」 tells the outing's preview alone.
    expect(screen.getByRole('button', { name: /^出かける 話題 2 親密度 中$/ })).toBeTruthy();
  });

  it('held: the talk goes on; short: the outing asks first and does not open', () => {
    const { h, need } = withTopics(1);
    fireEvent.click(screen.getByRole('button', { name: /会話/ }));
    expect(need).toHaveBeenLastCalledWith('TALK', expect.any(Function));
    expect(h.onAction).toHaveBeenCalledWith('TALK');
    fireEvent.click(screen.getByRole('button', { name: /^出かける/ }));
    expect(need).toHaveBeenLastCalledWith('OUTING', expect.any(Function));
    expect(screen.queryByText('カフェ')).toBeNull();
  });
});

describe('the short talk (T19-04, docs/02 §17.2)', () => {
  const topic = { topicId: 1, earnedAt: '2027-01-05T09:00:00.000Z', genre: null, words: [] } as never;
  const show = (held: number, left: number) => {
    const h = { onAdvance: vi.fn(), onNextStop: vi.fn(), onWatch: vi.fn(), onOpen: vi.fn(), onAction: vi.fn(), onOuting: vi.fn(), onChoose: vi.fn(), onDismiss: vi.fn() };
    const need = vi.fn((_: string, go: () => void) => go());
    render(<Stage data={{ ...base, shortTalk: { left, perDay: 1 } }} dashboard={dashboard} busy={false} outcome={null} {...h} topics={{ state: { held: Array(held).fill(topic), progress: 4, perTopic: 10, cap: 6 }, need }} />);
    return h;
  };
  it('no topic: the talk tile tells of today’s short talk, its affinity smaller; it goes on', () => {
    const h = show(0, 1);
    const tile = screen.getByRole('button', { name: /短い会話 今日 1\/1/ });
    expect(tile.textContent).not.toMatch(/話題 1/);
    fireEvent.click(tile);
    expect(h.onAction).toHaveBeenCalledWith('TALK');
  });
  it('a topic held: the talk on it first (no short talk told); used today: the topic again', () => {
    show(1, 1);
    expect(screen.getByRole('button', { name: /会話.*話題 1/ }).textContent).not.toMatch(/短い会話/);
    cleanup();
    show(0, 0);
    expect(screen.getByRole('button', { name: /会話.*話題 1/ }).textContent).not.toMatch(/短い会話/);
  });
});

describe('the locked scene (T15-03, ADR-021)', () => {
  it('a bubble with its title and the answers it takes; pressed, the stage asks to open it; nothing plays yet', () => {
    const onUnlock = vi.fn();
    const h = { onAdvance: vi.fn(), onNextStop: vi.fn(), onWatch: vi.fn(), onOpen: vi.fn(), onAction: vi.fn(), onOuting: vi.fn(), onChoose: vi.fn(), onDismiss: vi.fn() };
    render(<Stage data={{ ...base, lockedScene: { id: 7, title: 'チームの夕食', date: '2027-09-14' } }} dashboard={dashboard} busy={false} outcome={null} {...h} onUnlock={onUnlock} />);
    const bubble = screen.getByRole('button', { name: /チームの夕食.*カード3枚に答えて開く/ });
    fireEvent.click(bubble);
    expect(onUnlock).toHaveBeenCalledWith(7);
    expect(h.onChoose).not.toHaveBeenCalled();
    // The commands stay open: the GM can do something else (the scene becomes a letter).
    expect((screen.getByRole('button', { name: /会話/ }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('the rival ace the night before (T22-03)', () => {
  it('her face, 「相手のエース」 and her name inside the line', () => {
    const ace = { id: 'luana', playerId: 'P40', name: 'ルアナ', position: 'S', club: { abbr: 'DAL', name: 'Dallas', colors: { primary: '#123456', secondary: '#fff' } }, portrait: { seed: 9, appearance } };
    show({ ...base, character: { ...base.character!, line: '明日はダラス戦ですね。', rival: ace } });
    const bubble = screen.getByText('明日はダラス戦ですね。').parentElement!;
    expect(bubble.querySelector('.rival-ace')!.textContent).toBe('相手のエースルアナDAL・S');
  });
});

describe('the home as a model screen (T18-03)', () => {
  const primaries = () => [...document.querySelectorAll('[data-primary]')];
  it("one primary button, the recommendation; 「次の予定へ」 a secondary beside it; her own line", () => {
    const near = { ...base, character: { ...base.character!, level: 2, points: 45, line: '今日も一緒に頑張りましょう。' } };
    const h = show(near);
    expect(primaries()).toHaveLength(1);
    const main = screen.getByRole('button', { name: 'ソフィーと話す' });
    expect(main.hasAttribute('data-primary')).toBe(true);
    // The preview: the same as the talk tile's.
    expect([...main.querySelectorAll('.home-rec-chip')].map((c) => c.textContent)).toEqual(['親密度 小']);
    expect(main.textContent).toContain('エレーヌ：ソフィーと、もう少しで仲が深まりそうです。');
    expect(screen.getByRole('button', { name: /^会話( |$)/ }).querySelector('.ds-tile-note')!.textContent).toBe('親密度 小');
    fireEvent.click(main);
    expect(h.onAction).toHaveBeenLastCalledWith('TALK');
    const next = screen.getByRole('button', { name: '次の予定へ' });
    expect(next.hasAttribute('data-primary')).toBe(false);
    fireEvent.click(next);
    expect(h.onNextStop).toHaveBeenCalled();
    expect(screen.getByRole('log').textContent).toContain('今日も一緒に頑張りましょう。');
  });
  it('the day before the game: the game plan; the game day: watching is the one primary', () => {
    const h = show({ ...base, team: { ...base.team!, daysToGame: 1 } });
    fireEvent.click(screen.getByRole('button', { name: '作戦を確認する' }));
    expect(h.onOpen).toHaveBeenLastCalledWith('TACTICS');
    cleanup();
    const today = { ...base, calendar: { ...calendar, actionSlot: false, game: { ...calendar.game!, date: calendar.date, today: true } }, team: { ...base.team!, daysToGame: 0 } };
    const dash = { ...dashboard, nextMatch: { thisTurn: true, turnCode: 'W1', opponent: { abbr: 'DEN' } } } as unknown as DashboardData;
    const w = { onAdvance: vi.fn(), onNextStop: vi.fn(), onWatch: vi.fn(), onOpen: vi.fn(), onAction: vi.fn(), onOuting: vi.fn(), onChoose: vi.fn(), onDismiss: vi.fn() };
    render(<Stage data={today} dashboard={dash} busy={false} outcome={null} {...w} />);
    expect(primaries()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '観戦する' }));
    expect(w.onWatch).toHaveBeenCalled();
  });
  it('without a recommendation the next stop is the primary, with no second 「次の予定へ」', () => {
    show();
    expect(primaries()).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /次の予定へ/ })).toHaveLength(1);
  });
});

describe('the goals (T19-01)', () => {
  const goals: NonNullable<StageData['goals']> = {
    season: { year: 2027, tier: 'WINS3', current: 2, target: 3, met: false, out: false, reward: { cashM: 3, popularity: 2 }, celebrate: false },
    week: { game: { opponent: 'DEN', home: false, days: 5 }, focus: 'RUN_GAME' },
  };
  it('the chip 「今季 2/3勝」 (the week’s game on the header’s second line); pressed, today, this week and this season with one main button', () => {
    show({ ...base, goals });
    const rec = document.querySelector('.stage-main')!.getAttribute('aria-label')!;
    const band = screen.getByRole('button', { name: '目標を見る' });
    expect(band.textContent).toBe('今季 2/3勝');
    expect(band.closest('.home-chips')).toBeTruthy();
    expect(band.getAttribute('data-feel')).toBe('tap');
    fireEvent.click(band);
    const sheet = screen.getByRole('dialog', { name: '目標' });
    expect(within(sheet).getByRole('region', { name: '今日' }).textContent).toContain(rec);
    expect(within(sheet).getByRole('region', { name: '今週' }).textContent).toContain('DEN戦・アウェイ あと5日');
    expect(within(sheet).getByRole('region', { name: '今週' }).textContent).toContain('練習の焦点 ランゲーム');
    const season = within(sheet).getByRole('region', { name: '今季' });
    expect(season.textContent).toContain('3勝');
    expect(season.querySelector('[role=progressbar]')!.getAttribute('aria-valuenow')).toBe('2');
    expect(season.textContent).toContain('ご褒美 資金 $3M・人気 +2・記念絵');
    expect(sheet.querySelectorAll('[data-primary]')).toHaveLength(1);
  });
  it('a berth goal in words; met with its ceremony once (BIG), seen told to the save', () => {
    const seen = vi.fn();
    const h = { onAdvance: vi.fn(), onNextStop: vi.fn(), onWatch: vi.fn(), onOpen: vi.fn(), onAction: vi.fn(), onOuting: vi.fn(), onChoose: vi.fn(), onDismiss: vi.fn() };
    render(<Stage data={{ ...base, goals: { ...goals, season: { ...goals.season, tier: 'PLAYOFF', current: 1, target: 1, met: true, celebrate: true } } }} dashboard={dashboard} busy={false} outcome={null} onGoalSeen={seen} {...h} />);
    expect(screen.getByRole('button', { name: '目標を見る' }).textContent).toContain('今季の目標 達成');
    const big = document.querySelector('.ceremony-big')!;
    expect(big.textContent).toContain('今季の目標 達成「プレーオフ進出」');
    fireEvent.click(big);
    expect(seen).toHaveBeenCalledWith(2027);
    expect(document.querySelector('.ceremony-big')).toBeNull();
  });
});

describe('the chapters (T19-02)', () => {
  it("a chapter's BIG ceremony 「第3章 宿敵」 once, before the goal's; seen told to the save", () => {
    const seen = vi.fn();
    const goalSeen = vi.fn();
    const h = { onAdvance: vi.fn(), onNextStop: vi.fn(), onWatch: vi.fn(), onOpen: vi.fn(), onAction: vi.fn(), onOuting: vi.fn(), onChoose: vi.fn(), onDismiss: vi.fn() };
    const goals: NonNullable<StageData['goals']> = {
      season: { year: 2027, tier: 'WINS3', current: 3, target: 3, met: true, out: false, reward: { cashM: 3, popularity: 2 }, celebrate: true },
      week: {},
    };
    render(<Stage data={{ ...base, goals, chapter: { id: 'RIVAL', n: 3 } }} dashboard={dashboard} busy={false} outcome={null} onChapterSeen={seen} onGoalSeen={goalSeen} {...h} />);
    const big = () => document.querySelector('.ceremony-big');
    expect(big()!.getAttribute('data-tier')).toBe('BIG');
    expect(big()!.textContent).toContain('第3章 宿敵');
    fireEvent.click(big()!);
    expect(seen).toHaveBeenCalledWith('RIVAL');
    // Then the goal's.
    expect(big()!.textContent).toContain('今季の目標 達成');
    fireEvent.click(big()!);
    expect(goalSeen).toHaveBeenCalledWith(2027);
    expect(big()).toBeNull();
  });
});

describe('the home tidied (T25-01, docs/06 §4.0)', () => {
  const handlers = () => ({ onAdvance: vi.fn(), onNextStop: vi.fn(), onWatch: vi.fn(), onOpen: vi.fn(), onAction: vi.fn(), onOuting: vi.fn(), onChoose: vi.fn(), onDismiss: vi.fn() });
  const goals: NonNullable<StageData['goals']> = {
    season: { year: 2027, tier: 'WINS3', current: 0, target: 3, met: false, out: false, reward: { cashM: 3, popularity: 2 }, celebrate: false },
    week: {},
  };
  const offWeek: StageData['calendar'] = { ...calendar, date: '2028-02-14', weekday: 0, turnCode: 'O1', phase: 'OFFSEASON', kind: 'OFF', game: undefined as never };
  const topic = { topicId: 1, earnedAt: '2027-01-05T09:00:00.000Z', genre: null, words: [] } as never;

  it('one header: the date and the phase; the next game and the record; the goal, stamina and topics chips, each opening its sheet; the 「？」', async () => {
    const h = handlers();
    const onHelp = vi.fn();
    const resources = vi.fn(async () => ({ topics: { held: 11, cap: 12, perTopic: 10, progress: 7 }, points: 10, etoiles: 0, tickets: { held: 0, points: 0, perTicket: 300 }, knacks: { levels: 0, players: 0 } }));
    const dash = { ...dashboard, nextMatch: { thisTurn: false, turnCode: 'W1', opponent: { abbr: 'NYR' } }, user: { ...dashboard.user, wins: 0, losses: 0, place: 4 } } as unknown as DashboardData;
    render(<Stage data={{ ...base, calendar: offWeek, goals }} dashboard={dash} busy={false} outcome={null} {...h} onHelp={onHelp} topics={{ state: { held: Array(11).fill(topic), progress: 7, perTopic: 10, cap: 12 }, need: vi.fn(), resources }} />);
    const head = document.querySelector('.home-head')!;
    expect(head.querySelector('.home-day strong')!.textContent).toBe('2月14日（月）');
    expect(head.querySelector('.home-phase')!.textContent).toBe('オフ1');
    expect(head.querySelector('.home-next-line .home-countdown')!.textContent).toBe('次の試合 第1週 vs NYR');
    expect(head.querySelector('.home-next-line .stage-record')!.textContent).toBe('0勝0敗 地区4位');
    const chips = within(head.querySelector('.home-chips') as HTMLElement);
    expect(chips.getByRole('button', { name: '目標を見る' }).textContent).toBe('今季 0/3勝');
    expect(chips.getByRole('button', { name: 'チームの状況' }).textContent).toBe('体力 65好調');
    const topicsChip = chips.getByRole('button', { name: /^話題 11/ });
    expect(topicsChip.textContent).toBe('話題 11 · あと3問');
    // No genres' emoji and no bar.
    expect(head.querySelector('.topic-genres, .topic-bar, progress')).toBeNull();
    fireEvent.click(chips.getByRole('button', { name: '目標を見る' }));
    expect(screen.getByRole('dialog', { name: '目標' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog', { name: '目標' })).getAllByRole('button', { name: /閉じる/ })[0]!);
    fireEvent.click(chips.getByRole('button', { name: 'チームの状況' }));
    expect(h.onOpen).toHaveBeenLastCalledWith('DASHBOARD_DETAIL');
    fireEvent.click(topicsChip);
    expect(await screen.findByRole('dialog', { name: '手持ち' })).toBeTruthy();
    fireEvent.click(within(head as HTMLElement).getByRole('button', { name: 'この画面のヘルプと用語集' }));
    expect(onHelp).toHaveBeenCalled();
  });

  it('the week strip: none in a week of rest only; one line in a week with a game', () => {
    show({ ...base, calendar: offWeek });
    expect(document.querySelector('.ds-weekstrip')).toBeNull();
    cleanup();
    show();
    const strip = document.querySelector('.home-head .ds-weekstrip.compact')!;
    expect(strip.querySelectorAll('li')).toHaveLength(7);
    expect(strip.querySelector('li.today')).toBeTruthy();
    expect(strip.querySelector('li.kind-game')).toBeTruthy();
    expect(strip.querySelector('li.kind-practice')).toBeTruthy();
  });

  it('「出かける」: the outing and the intimate spots in one — after her, 「街」 and 「施設」, each card with its preview and its own action', () => {
    const portrait = base.character!.portrait;
    const venues: NonNullable<StageData['venues']> = {
      facility: [
        { id: 'sauna', name: 'サウナ', tier: 2, location: 'sauna', present: [{ playerId: 'P12', name: 'ソフィー', portrait, invites: true } as never] },
        { id: 'spa', name: 'スパ', tier: 2, location: 'spa', facilityLevel: 3, locked: 'FACILITY', present: [] },
      ],
      outside: [],
    };
    const h = handlers();
    const onVenue = vi.fn();
    const need = vi.fn((_: string, go: () => void) => go());
    render(<Stage data={{ ...base, venues, settings: { ...base.settings, fanService: 2 } }} dashboard={dashboard} busy={false} outcome={null} {...h} onVenue={onVenue} topics={{ state: { held: Array(3).fill(topic), progress: 0, perTopic: 10, cap: 6 }, need }} />);
    // The tile's preview: the outing's and the spot's in one range.
    const tile = screen.getByRole('button', { name: /^出かける/ });
    expect([...tile.querySelectorAll('.ds-tile-note')].map((e) => e.textContent!.trim())).toEqual(['話題 2〜3', '親密度 中〜大']);
    fireEvent.click(tile);
    expect(screen.getByRole('region', { name: '誰を誘う？' }).querySelector('.outing-kind')!.textContent).toBe('出かける');
    fireEvent.click(screen.getByRole('button', { name: /^ソフィー・WR/ }));
    const where = screen.getByRole('region', { name: 'どこへ行く？' });
    expect([...where.querySelectorAll('.outing-section')].map((e) => e.textContent)).toEqual(['街', '施設']);
    const town = within(screen.getByRole('group', { name: '街' }));
    expect(town.getByRole('button', { name: 'ソフィーとカフェへ' }).querySelector('.outing-spot-pv')!.textContent).toBe('話題 2 · 親密度 中');
    const facility = within(screen.getByRole('group', { name: '施設' }));
    const sauna = facility.getByRole('button', { name: 'ソフィーとサウナへ行く' });
    expect(sauna.querySelector('.outing-spot-pv')!.textContent).toBe('話題 3 · 親密度 大');
    // The facility's spot not open yet: its level, as before.
    expect(where.textContent).toContain('スパ：リカバリー施設 Lv3 で使えます');
    fireEvent.click(sauna);
    expect(need).toHaveBeenLastCalledWith('VENUE', expect.any(Function));
    expect(onVenue).toHaveBeenLastCalledWith('sauna', 'P12');
    // And the town: the outing.
    fireEvent.click(screen.getByRole('button', { name: /^出かける/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Dana Kim/ }));
    expect(screen.getByText('今日、Dana Kimは施設に来ていないようです。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dana Kimとカフェへ' }));
    expect(h.onOuting).toHaveBeenLastCalledWith('P40', 'cafe');
  });

  it('「出かける」 is grey only with no one to take out and no spot; with spots alone it opens their invitations', () => {
    const h = handlers();
    render(<Stage data={{ ...base, outing: { partners: [], spots: [] } }} dashboard={dashboard} busy={false} outcome={null} {...h} />);
    expect((screen.getByRole('button', { name: /^出かける/ }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    const venues: NonNullable<StageData['venues']> = { facility: [{ id: 'sauna', name: 'サウナ', tier: 2, location: 'sauna', present: [] }], outside: [] };
    render(<Stage data={{ ...base, outing: { partners: [], spots: [] }, venues }} dashboard={dashboard} busy={false} outcome={null} {...handlers()} />);
    const tile = screen.getByRole('button', { name: /^出かける/ }) as HTMLButtonElement;
    expect(tile.disabled).toBe(false);
    fireEvent.click(tile);
    expect(screen.getByRole('dialog', { name: '誘われています' })).toBeTruthy();
  });
});
