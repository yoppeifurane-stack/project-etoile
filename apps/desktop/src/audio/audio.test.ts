import { describe, expect, it, vi } from 'vitest';
import { AudioManager, CHANGE_FADE, DUCK } from './manager.ts';
import { DEFAULT_VOLUMES, loadVolumes, saveVolumes } from './settings.ts';

/** A fake Web Audio context: records the gains' ramps and the sources started. */
function fakeContext() {
  const events: string[] = [];
  let gains = 0;
  const param = (name: string) => ({
    value: 1,
    setValueAtTime(v: number, at: number) { this.value = v; events.push(`${name} set ${v} @${at}`); },
    linearRampToValueAtTime(v: number, at: number) { this.value = v; events.push(`${name} ramp ${v} @${at}`); },
    setTargetAtTime(v: number) { this.value = v; events.push(`${name} target ${v}`); },
    cancelScheduledValues() {},
  });
  const ctx = {
    currentTime: 10,
    state: 'suspended',
    destination: {},
    createGain() {
      const g = { name: `g${gains++}`, gain: param(`g${gains - 1}`), connect() {} };
      return g;
    },
    createBufferSource() {
      return { buffer: null as { duration: number } | null, connect() {}, start(at: number) { events.push(`start ${this.buffer?.duration} @${at}`); }, stop() {} };
    },
    createOscillator() {
      return { frequency: param('osc'), connect() {}, start() { events.push('click'); }, stop() {} };
    },
    async decodeAudioData(data: ArrayBuffer) {
      if (data.byteLength === 0) throw new Error('bad');
      return { duration: data.byteLength };
    },
    resume: vi.fn(async () => {}),
    suspend: vi.fn(async () => {}),
  };
  return { ctx, events };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('the audio manager (AS-07)', () => {
  it('waits for the first gesture, then plays the track asked for', async () => {
    const { ctx, events } = fakeContext();
    const m = new AudioManager({ context: () => ctx as never, load: async () => new ArrayBuffer(60) });
    m.music({ key: 'home_calm', url: '/a/home_calm.mp3', file: 'bgm/home_calm.mp3' });
    await flush();
    expect(events.filter((e) => e.startsWith('start'))).toEqual([]);
    m.unlock();
    await flush();
    expect(ctx.resume).toHaveBeenCalled();
    expect(m.current()).toBe('home_calm');
    expect(events).toContain('start 60 @10');
    // the track fades in over the change fade
    expect(events).toContain(`g6 ramp 1 @${10 + CHANGE_FADE}`);
  });
  it('every gesture starts a context that is not running; the track is asked for once (T8-03)', async () => {
    const { ctx, events } = fakeContext();
    const m = new AudioManager({ context: () => ctx as never, load: async () => new ArrayBuffer(60) });
    m.music({ key: 'home_calm', url: '/a/home_calm.mp3', file: 'bgm/home_calm.mp3' });
    m.unlock(); // the touch's pointerdown: the iPhone does not let it start
    m.unlock(); // the touchend
    await flush();
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    expect(m.running).toBe(false);
    ctx.state = 'running';
    expect(m.running).toBe(true);
    m.unlock();
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    ctx.state = 'interrupted'; // a phone call
    m.unlock();
    expect(ctx.resume).toHaveBeenCalledTimes(3);
    expect(events.filter((e) => e.startsWith('start 60'))).toHaveLength(1);
  });
  it('the volumes and mute go to the buses', () => {
    const { ctx, events } = fakeContext();
    const m = new AudioManager({ context: () => ctx as never, volumes: { ...DEFAULT_VOLUMES, bgm: 0.3 } });
    m.unlock();
    expect(events).toContain('g1 target 0.3');
    m.setVolumes({ ...DEFAULT_VOLUMES, muted: true });
    expect(events).toContain('g0 target 0');
  });
  it('a jingle ducks the music and brings it back', async () => {
    const { ctx, events } = fakeContext();
    const m = new AudioManager({ context: () => ctx as never, load: async () => new ArrayBuffer(3) });
    m.unlock();
    m.jingle({ key: 'touchdown', url: '/a/t.mp3', file: 'jingle/touchdown.mp3' });
    await flush();
    // g2 is the duck under the music bus
    expect(events).toContain(`g2 ramp ${DUCK} @10.15`);
    expect(events).toContain('g2 ramp 1 @13.6');
  });
  it('a voice (T17-06): on its own bus at the 「声」 volume, the music ducked; a newer one wins', async () => {
    const { ctx, events } = fakeContext();
    const m = new AudioManager({ context: () => ctx as never, load: async (url) => new ArrayBuffer(url.length), volumes: { ...DEFAULT_VOLUMES, voice: 0.7 } });
    m.unlock();
    // g5 is the voices' bus
    expect(events).toContain('g5 target 0.7');
    m.voice({ key: 'eva_right', url: '/v/1.ogg', file: 'v1' });
    m.voice({ key: 'eva_right', url: '/v/22.ogg', file: 'v2' });
    await flush();
    expect(events.filter((e) => e.startsWith('start'))).toEqual(['start 9 @10']);
    expect(events).toContain(`g2 ramp ${DUCK} @10.15`);
  });
  it('a file that cannot be decoded is reported', async () => {
    const { ctx } = fakeContext();
    const onError = vi.fn();
    const m = new AudioManager({ context: () => ctx as never, load: async () => new ArrayBuffer(0), onError });
    m.unlock();
    m.music({ key: 'home_calm', url: '/a/x.mp3', file: 'bgm/home_calm.mp3' });
    await flush();
    await flush();
    expect(onError).toHaveBeenCalledWith('bgm/home_calm.mp3');
    expect(m.current()).toBeUndefined();
  });
  it('hidden: suspended; shown: resumed; a click is a short tick', () => {
    const { ctx, events } = fakeContext();
    const m = new AudioManager({ context: () => ctx as never });
    m.unlock();
    m.setHidden(true);
    expect(ctx.suspend).toHaveBeenCalled();
    m.se('click');
    expect(events).not.toContain('click');
    m.setHidden(false);
    m.se('click');
    expect(events).toContain('click');
  });
  it('without Web Audio it stays silent', () => {
    const m = new AudioManager({ context: () => undefined });
    m.unlock();
    m.music({ key: 'x', url: 'u', file: 'f' });
    m.se('click');
    expect(m.current()).toBeUndefined();
  });
});

describe('the volume settings', () => {
  it('saved and read back, clamped; defaults when broken', () => {
    const store = new Map<string, string>();
    const s = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(loadVolumes(s)).toEqual(DEFAULT_VOLUMES);
    saveVolumes({ master: 0.5, bgm: 2, jingle: 0.1, se: 0, voice: 0.4, muted: true, tap: false }, s);
    expect(loadVolumes(s)).toEqual({ master: 0.5, bgm: 1, jingle: 0.1, se: 0, voice: 0.4, muted: true, tap: false });
    store.set('etoile.audio.v1', '{bad');
    expect(loadVolumes(s)).toEqual(DEFAULT_VOLUMES);
    expect(loadVolumes({ getItem: () => { throw new Error('blocked'); } })).toEqual(DEFAULT_VOLUMES);
  });
});
