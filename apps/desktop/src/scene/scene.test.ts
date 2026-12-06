import { describe, expect, it } from 'vitest';
import { EMPTY_MANIFEST, type Manifest } from '@etoile/assets';
import { AssetProvider } from './provider.ts';
import { LAYER, SceneDirector, type AudioSink, type FxSink } from './director.ts';

const e = (file: string, extra: object = {}) => ({ file, bytes: 1, ...extra });
const manifest: Manifest = {
  ...EMPTY_MANIFEST,
  bg: { city_night: [e('bg/city_night.webp')], stadium_night: [e('bg/stadium_night.webp'), e('bg/stadium_night_2.webp')], office_day: [e('bg/office_day.webp')] },
  bgm: { home_calm: [e('bgm/home_calm.mp3')], match_tense: [e('bgm/match_tense.mp3')], office_calm: [e('bgm/office_calm.mp3')] },
  jingle: { touchdown: [e('jingle/touchdown.mp3')] },
  fx: { win: [e('fx/win.mp4', { poster: 'fx/win.webp' })] },
};

function make() {
  const d = new SceneDirector(new AssetProvider({ manifest, base: '/assets/' }));
  const music: (string | null)[] = [];
  const jingles: string[] = [];
  const fx: { key: string; url?: string; poster?: string }[] = [];
  d.audio = { music: (t) => music.push(t ? t.url : null), jingle: (c) => jingles.push(c.url) } satisfies AudioSink;
  d.fx = { play: (f) => fx.push(f) } satisfies FxSink;
  return { d, music, jingles, fx };
}

describe('the scene director (AS-06)', () => {
  it('a scene picks its background and music through the fallbacks', () => {
    const { d, music } = make();
    d.push('stage', { location: 'cafe', time: 'night', weather: 'rain' }, LAYER.stage);
    // cafe_night_rain → cafe_night → … → city (cafe's near place) at night
    expect(d.getSnapshot().background?.url).toBe('/assets/bg/city_night.webp');
    expect(d.getSnapshot().music).toBe('home_calm');
    expect(music).toEqual(['/assets/bgm/home_calm.mp3']);
  });
  it('the top layer wins; closing it gives the scene back without restarting the music twice', () => {
    const { d, music } = make();
    const base = d.push('office', { time: 'day' }, LAYER.base);
    const stage = d.push('stage', { location: 'city', time: 'night', weather: 'clear' }, LAYER.stage);
    expect(d.getSnapshot().scene).toBe('stage');
    // a base pushed later stays under the stage
    const base2 = d.push('learning', { time: 'day' }, LAYER.base);
    expect(d.getSnapshot().scene).toBe('stage');
    d.pop(base2);
    const match = d.push('match', { time: 'night', weather: 'clear', state: 'close' }, LAYER.match);
    expect(d.getSnapshot().background?.file).toBe('bg/stadium_night.webp');
    d.update(match, 'match', { time: 'night', weather: 'clear', state: 'behind' });
    expect(music.filter((m) => m?.includes('match_tense')).length).toBe(1);
    d.pop(match);
    d.pop(stage);
    expect(d.getSnapshot()).toMatchObject({ scene: 'office', background: { file: 'bg/office_day.webp' }, music: 'office_calm' });
    d.pop(base);
    expect(d.getSnapshot().scene).toBeUndefined();
  });
  it('the alternates turn each time the background is shown again', () => {
    const { d } = make();
    const files: (string | undefined)[] = [];
    for (let i = 0; i < 3; i++) {
      const id = d.push('playoff', {}, LAYER.match);
      files.push(d.getSnapshot().background?.file);
      d.pop(id);
    }
    expect(files).toEqual(['bg/stadium_night.webp', 'bg/stadium_night_2.webp', 'bg/stadium_night.webp']);
  });
  it('a file that fails is not used again', () => {
    const { d } = make();
    d.push('stage', { location: 'city', time: 'night', weather: 'clear' }, LAYER.stage);
    d.fail('bg/city_night.webp');
    // city's other times, then its near place (office), nearest time first
    expect(d.getSnapshot().background?.file).toBe('bg/office_day.webp');
    d.fail('bg/office_day.webp');
    expect(d.getSnapshot().background).toBeUndefined();
  });
  it('moments: a jingle when there is one, an effect or its banner', () => {
    const { d, jingles, fx } = make();
    d.cue('match.score', { event: 'touchdown' });
    d.cue('match.score', { event: 'field_goal' });
    d.cue('match.end', { outcome: 'win', time: 'night', weather: 'clear', result: 'W' });
    d.cue('match.end', { outcome: 'loss' });
    expect(jingles).toEqual(['/assets/jingle/touchdown.mp3']);
    expect(fx).toEqual([
      { key: 'touchdown' },
      { key: 'win', url: '/assets/fx/win.mp4', file: 'fx/win.mp4', poster: '/assets/fx/win.webp' },
      { key: 'loss' },
    ]);
  });
  it('without assets: the gradient and silence', () => {
    const d = new SceneDirector(new AssetProvider({ manifest: EMPTY_MANIFEST }));
    d.push('stage', { location: 'city', time: 'day', weather: 'clear' }, LAYER.stage);
    expect(d.getSnapshot()).toEqual({ scene: 'stage' });
  });
});

describe('the background by the screen (AS-12)', () => {
  const tall = (file: string) => e(file, { width: 1707, height: 2560, orientation: 'portrait' });
  const wide = (file: string) => e(file, { width: 2560, height: 1440, orientation: 'landscape' });
  it('portrait first on a tall screen, `_wide` first on a landscape one; the screen turning chooses again', () => {
    const m: Manifest = { ...EMPTY_MANIFEST, bg: { office_day: [tall('bg/office_day.webp'), wide('bg/office_day_wide.webp')], city_day: [tall('bg/city_day.webp')] } };
    const d = new SceneDirector(new AssetProvider({ manifest: m, base: '/a/' }));
    d.push('stage', { location: 'office', time: 'day', weather: 'clear' }, LAYER.stage);
    expect(d.getSnapshot().background).toMatchObject({ url: '/a/bg/office_day_wide.webp', fit: 'cover' });
    d.setScreen('portrait');
    expect(d.getSnapshot().background).toMatchObject({ url: '/a/bg/office_day.webp', fit: 'cover' });
    d.setScreen('landscape');
    d.push('stage', { location: 'city', time: 'day', weather: 'clear' }, LAYER.event);
    // no `_wide`: the portrait picture at full height with blurred sides
    expect(d.getSnapshot().background).toMatchObject({ url: '/a/bg/city_day.webp', fit: 'pillar' });
  });
});

describe('the match moments (AS-06)', async () => {
  const { matchMoments, matchState } = await import('../match/MatchViewer.tsx');
  const play = (over: object) => ({ no: 1, period: 1, clock: 600, offense: 'HOME', score: { home: 0, away: 0 }, ...over }) as never;
  it('the user scoring and taking the ball away; nothing when jumping ahead', () => {
    const plays = [
      play({ scoreType: 'TOUCHDOWN', score: { home: 6, away: 0 } }),
      play({ scoreType: 'PAT', score: { home: 7, away: 0 } }),
      play({ offense: 'AWAY', turnover: 'INTERCEPTION', score: { home: 7, away: 0 } }),
      play({ offense: 'AWAY', scoreType: 'FIELD_GOAL', score: { home: 7, away: 3 } }),
    ];
    expect(matchMoments(plays, 0, 3, 'HOME')).toEqual(['touchdown', 'turnover']);
    expect(matchMoments(plays, 3, 4, 'HOME')).toEqual([]);
    expect(matchMoments(plays, 3, 4, 'AWAY')).toEqual(['field_goal']);
    expect(matchMoments(plays, 0, 4, 'HOME')).toEqual([]);
  });
  it('the state for the music', () => {
    expect(matchState(undefined, 'HOME')).toBe('normal');
    expect(matchState(play({ score: { home: 14, away: 0 } }), 'HOME')).toBe('ahead');
    expect(matchState(play({ score: { home: 14, away: 0 } }), 'AWAY')).toBe('behind');
    expect(matchState(play({ period: 4, clock: 120, score: { home: 10, away: 14 } }), 'HOME')).toBe('late');
    expect(matchState(play({ score: { home: 3, away: 0 } }), 'HOME')).toBe('close');
  });
});

describe('the learning scene (T9-02)', () => {
  const m: Manifest = {
    ...EMPTY_MANIFEST,
    bg: { locker_day: [e('bg/locker_day.webp')], cafe_night: [e('bg/cafe_night.webp')] },
    bgm: { study_calm: [e('bgm/study_calm.mp3')] },
    jingle: { answer_correct: [e('jingle/answer_correct.mp3')], answer_wrong: [e('jingle/answer_wrong.mp3')], session_complete: [e('jingle/session_complete.mp3')] },
  };
  const make2 = () => {
    const d = new SceneDirector(new AssetProvider({ manifest: m, base: '/a/' }));
    const music: (string | null)[] = [];
    const jingles: string[] = [];
    d.audio = { music: (t) => music.push(t ? t.url : null), jingle: (c) => jingles.push(c.url) };
    return { d, music, jingles };
  };
  it('the library by day (the locker when it is missing), the cafe at night; the study music', () => {
    const { d, music } = make2();
    const id = d.push('learning', { time: 'day' }, LAYER.base);
    expect(d.getSnapshot().background?.url).toBe('/a/bg/locker_day.webp');
    expect(music).toEqual(['/a/bgm/study_calm.mp3']);
    d.update(id, 'learning', { time: 'night' });
    expect(d.getSnapshot().background?.url).toBe('/a/bg/cafe_night.webp');
  });
  it('an answer cues its jingle (an accent slip is right); the end of a session its own', () => {
    const { d, jingles } = make2();
    d.cue('learning.answer', { verdict: 'CORRECT' });
    d.cue('learning.answer', { verdict: 'ACCENT' });
    d.cue('learning.answer', { verdict: 'WRONG' });
    d.cue('learning.end', {});
    expect(jingles).toEqual(['/a/jingle/answer_correct.mp3', '/a/jingle/answer_correct.mp3', '/a/jingle/answer_wrong.mp3', '/a/jingle/session_complete.mp3']);
  });
});
