/**
 * AudioManager (docs/12 §7, Web Audio): the music with a crossfade at the loop's seam and between
 * tracks (1.5 s), the jingles with the music ducked under them, the click effect, the volumes, the
 * first click or tap that allows sound, and a pause while the window is hidden.
 * @see docs/12_assets.md §7
 */
import type { AudioSink } from '../scene/director.ts';
import { DEFAULT_VOLUMES, type Volumes } from './settings.ts';

/** The crossfade between tracks (s). */
export const CHANGE_FADE = 1.5;
/** The crossfade at the loop's seam (s; at most a quarter of the track). */
export const LOOP_FADE = 2;
/** The music's level under a jingle. */
export const DUCK = 0.3;

type Ctx = BaseAudioContext & { resume(): Promise<void>; suspend(): Promise<void>; readonly state: string };

interface Playing {
  key: string;
  file: string;
  buffer: AudioBuffer;
  gain: GainNode;
  sources: AudioBufferSourceNode[];
  timer: ReturnType<typeof setTimeout> | undefined;
}

export interface AudioManagerOptions {
  /** Makes the context (tests pass a fake). Undefined: no Web Audio, the manager stays silent. */
  readonly context?: () => Ctx | undefined;
  /** Reads a file (the app's own files; no network, rule 8). */
  readonly load?: (url: string) => Promise<ArrayBuffer>;
  /** A file that could not be read or decoded. */
  readonly onError?: (file: string) => void;
  readonly volumes?: Volumes;
}

/** One silent sample (WebKit lets a context run once a sound has started inside a gesture). */
function silentSound(ctx: Ctx): void {
  try {
    const source = ctx.createBufferSource();
    source.buffer = ctx.createBuffer(1, 1, 22050);
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // A context without buffers (the tests' fake): nothing to do.
  }
}

export class AudioManager implements AudioSink {
  private ctx: Ctx | undefined;
  private readonly makeContext: () => Ctx | undefined;
  private readonly load: (url: string) => Promise<ArrayBuffer>;
  private readonly onError: (file: string) => void;
  private master: GainNode | undefined;
  private bgmBus: GainNode | undefined;
  private duck: GainNode | undefined;
  private jingleBus: GainNode | undefined;
  private seBus: GainNode | undefined;
  private volumes: Volumes;
  private unlocked = false;
  private hidden = false;
  private playing: Playing | undefined;
  /** The track asked for before the sound was allowed (or while it loads). */
  private wanted: { key: string; url: string; file: string } | null = null;
  private readonly buffers = new Map<string, Promise<AudioBuffer>>();
  private duckUntil = 0;

  constructor(opts: AudioManagerOptions = {}) {
    this.makeContext = opts.context ?? (() => (typeof AudioContext === 'undefined' ? undefined : (new AudioContext() as Ctx)));
    this.load = opts.load ?? (async (url) => (await fetch(url)).arrayBuffer());
    this.onError = opts.onError ?? (() => {});
    this.volumes = opts.volumes ?? DEFAULT_VOLUMES;
  }

  /**
   * A click, tap or key: the context starts (the browser allows sound after a gesture). Called
   * on every gesture (T8-03): on the iPhone a touch's `pointerdown` does not count, only the
   * `touchend`/`pointerup`/`click` after it, and the context can stop again (a call, another
   * app's sound), so a later gesture starts it again. A silent sound inside the gesture is what
   * older WebKit needs to let the context run.
   */
  unlock(): void {
    const first = !this.unlocked;
    this.unlocked = true;
    const ctx = this.context();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      void ctx.resume().catch(() => undefined);
      silentSound(ctx);
    }
    if (first && this.wanted) this.music(this.wanted);
  }

  /** Whether the sound is running (the context started by a gesture). */
  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  /** The window was hidden or shown again. */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    const ctx = this.ctx;
    if (!ctx || !this.unlocked) return;
    void (hidden ? ctx.suspend() : ctx.resume());
  }

  get isHidden(): boolean {
    return this.hidden;
  }

  /** The volumes now. */
  getVolumes(): Volumes {
    return this.volumes;
  }

  setVolumes(v: Volumes): void {
    this.volumes = v;
    this.applyVolumes();
  }

  /** The track playing (tests, the asset screen). */
  current(): string | undefined {
    return this.playing?.key;
  }

  music(track: { key: string; url: string; file: string } | null): void {
    this.wanted = track;
    if (!this.unlocked) return;
    const ctx = this.context();
    if (!ctx) return;
    if (track === null) {
      this.fadeOut(this.playing);
      this.playing = undefined;
      return;
    }
    if (this.playing?.key === track.key && this.playing.file === track.file) return;
    void this.buffer(track.url, track.file).then((buffer) => {
      if (!buffer || this.wanted !== track) return;
      this.fadeOut(this.playing);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(1, ctx.currentTime + CHANGE_FADE);
      gain.connect(this.duck!);
      const p: Playing = { key: track.key, file: track.file, buffer, gain, sources: [], timer: undefined };
      this.playing = p;
      this.loop(p, ctx.currentTime, false);
    });
  }

  jingle(clip: { key: string; url: string; file: string }): void {
    if (!this.unlocked) return;
    const ctx = this.context();
    if (!ctx) return;
    void this.buffer(clip.url, clip.file).then((buffer) => {
      if (!buffer) return;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.jingleBus!);
      const now = ctx.currentTime;
      const end = now + buffer.duration;
      const d = this.duck!.gain;
      d.cancelScheduledValues(now);
      d.setValueAtTime(d.value, now);
      d.linearRampToValueAtTime(DUCK, now + 0.15);
      this.duckUntil = Math.max(this.duckUntil, end);
      d.setValueAtTime(DUCK, this.duckUntil);
      d.linearRampToValueAtTime(1, this.duckUntil + 0.6);
      src.start(now);
    });
  }

  /** The click of a button (a short synthesized tick; no file needed). */
  se(_name: string): void {
    if (!this.unlocked || this.hidden) return;
    const ctx = this.context();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.setValueAtTime(1400, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.25, now + 0.004);
    g.gain.linearRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(g);
    g.connect(this.seBus!);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  private context(): Ctx | undefined {
    if (this.ctx) return this.ctx;
    const ctx = this.makeContext();
    if (!ctx) return undefined;
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    this.bgmBus = ctx.createGain();
    this.duck = ctx.createGain();
    this.duck.connect(this.bgmBus);
    this.bgmBus.connect(this.master);
    this.jingleBus = ctx.createGain();
    this.jingleBus.connect(this.master);
    this.seBus = ctx.createGain();
    this.seBus.connect(this.master);
    this.applyVolumes();
    return ctx;
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const v = this.volumes;
    const now = this.ctx.currentTime;
    this.master!.gain.setTargetAtTime(v.muted ? 0 : v.master, now, 0.02);
    this.bgmBus!.gain.setTargetAtTime(v.bgm, now, 0.02);
    this.jingleBus!.gain.setTargetAtTime(v.jingle, now, 0.02);
    this.seBus!.gain.setTargetAtTime(v.se, now, 0.02);
  }

  private buffer(url: string, file: string): Promise<AudioBuffer | undefined> {
    let b = this.buffers.get(url);
    if (!b) {
      b = this.load(url).then((data) => this.ctx!.decodeAudioData(data));
      this.buffers.set(url, b);
      // keep a few decoded tracks
      if (this.buffers.size > 8) this.buffers.delete(this.buffers.keys().next().value!);
    }
    return b.catch(() => {
      this.buffers.delete(url);
      this.onError(file);
      return undefined;
    });
  }

  /** Starts one pass of the track at `at`, and the next pass before it ends, overlapped. */
  private loop(p: Playing, at: number, fadeIn: boolean): void {
    const ctx = this.ctx!;
    const fade = Math.min(LOOP_FADE, p.buffer.duration / 4);
    const src = ctx.createBufferSource();
    src.buffer = p.buffer;
    const g = ctx.createGain();
    g.gain.setValueAtTime(fadeIn ? 0 : 1, at);
    if (fadeIn) g.gain.linearRampToValueAtTime(1, at + fade);
    const end = at + p.buffer.duration;
    g.gain.setValueAtTime(1, end - fade);
    g.gain.linearRampToValueAtTime(0, end);
    src.connect(g);
    g.connect(p.gain);
    src.start(at);
    src.stop(end + 0.05);
    p.sources.push(src);
    if (p.sources.length > 2) p.sources.shift();
    const next = end - fade;
    // schedule the next pass a little before the seam (the timer only needs to be early)
    p.timer = setTimeout(() => {
      if (this.playing === p) this.loop(p, next, true);
    }, Math.max(0, (next - ctx.currentTime - 1) * 1000));
  }

  private fadeOut(p: Playing | undefined): void {
    if (!p || !this.ctx) return;
    clearTimeout(p.timer);
    const now = this.ctx.currentTime;
    p.gain.gain.cancelScheduledValues(now);
    p.gain.gain.setValueAtTime(p.gain.gain.value, now);
    p.gain.gain.linearRampToValueAtTime(0, now + CHANGE_FADE);
    for (const s of p.sources) {
      try {
        s.stop(now + CHANGE_FADE + 0.05);
      } catch {
        // already stopped
      }
    }
  }
}
