/**
 * SceneDirector (docs/12 §7): screens say which scene they show (a scene key and its context); the
 * director picks the background and the music through `scenes.json` and the fallbacks, and plays the
 * moments (a jingle, an effect). Screens are layers: the top one (the highest priority, then the
 * latest) decides the background and the music, so a match over the stage takes the sound and gives
 * it back when it closes.
 * @see docs/12_assets.md §5, §7
 */
import { sceneAssets, type BgFit, type Orientation, type SceneContext, type UserAssetRow, type UserAssetUrl } from '@etoile/assets';
import { AssetProvider } from './provider.ts';
import { JINGLE_SE, SE_JINGLE, type SeName } from '../audio/synth.ts';

/** Where the music and the jingles go (the AudioManager, AS-07). */
export interface AudioSink {
  /** Play a track (crossfading from the current one), or `null` for silence. */
  music(track: { readonly key: string; readonly url: string; readonly file: string } | null): void;
  jingle(clip: { readonly key: string; readonly url: string; readonly file: string }): void;
  /** A synthesized effect, for a jingle that has no file (T12-02). */
  se?(name: string): void;
}

/** Where the effects go (the FxPlayer, AS-09): no `url` means the text banner. */
export interface FxSink {
  play(fx: {
    readonly key: string;
    readonly url?: string;
    readonly poster?: string;
    readonly file?: string;
    readonly detail?: string;
  }): void;
}

/** What the screens show now. */
export interface SceneSnapshot {
  readonly scene?: string;
  /** The background picture, or `undefined` for the gradient. */
  readonly background?: { readonly key: string; readonly url: string; readonly file: string; readonly fit: BgFit };
  /** The music key playing (or kept). */
  readonly music?: string;
}

/** The layers' priorities (higher is on top). */
export const LAYER = { base: 0, stage: 1, event: 2, match: 3 } as const;

interface Layer {
  key: string;
  ctx: SceneContext;
  priority: number;
  seq: number;
}

export class SceneDirector {
  readonly provider: AssetProvider;
  audio: AudioSink | undefined;
  fx: FxSink | undefined;
  private readonly layers = new Map<number, Layer>();
  private nextId = 1;
  private seq = 0;
  private snapshot: SceneSnapshot = {};
  private bgName: string | undefined;
  /** The screen's shape (AS-12): the background is chosen for it. */
  private screen: Orientation = 'landscape';
  private readonly listeners = new Set<() => void>();

  constructor(provider: AssetProvider = new AssetProvider()) {
    this.provider = provider;
  }

  /** Shows a scene on a layer; returns the layer's id. */
  push(key: string, ctx: SceneContext, priority: number): number {
    const id = this.nextId++;
    this.layers.set(id, { key, ctx, priority, seq: this.seq++ });
    this.apply();
    return id;
  }

  /** Changes a layer's scene (it keeps its place). */
  update(id: number, key: string, ctx: SceneContext): void {
    const l = this.layers.get(id);
    if (!l) return;
    l.key = key;
    l.ctx = ctx;
    this.apply();
  }

  /** Removes a layer (its screen closed). */
  pop(id: number): void {
    if (this.layers.delete(id)) this.apply();
  }

  /**
   * Plays a scene's moment: its jingle and its effect (an effect without a file is a banner).
   * `detail`: a line under the banner (who learned what, T7-03).
   */
  cue(key: string, ctx: SceneContext, detail?: string): void {
    const names = sceneAssets(key, ctx, this.provider.scenes);
    if (names.jingle) {
      const e = this.provider.one('jingle', names.jingle);
      if (e) this.audio?.jingle({ key: names.jingle, url: this.provider.url(e.file), file: e.file });
      else {
        // No file yet: the synthesized effect stands in (T12-02, ADR-016).
        const se = JINGLE_SE[names.jingle];
        if (se) this.audio?.se?.(se);
      }
    }
    // only the effects' events have a moment on screen (a field goal is a jingle only)
    if (names.fx && this.provider.vocabulary.fx.events.includes(names.fx)) {
      const e = this.provider.one('fx', names.fx);
      this.fx?.play({
        key: names.fx,
        ...(detail ? { detail } : {}),
        ...(e
          ? {
              url: this.provider.url(e.file),
              file: e.file,
              ...(e.poster ? { poster: this.provider.url(e.poster) } : {}),
            }
          : {}),
      });
    }
  }

  /**
   * An effect a screen asks for by name (T12-02): its jingle when the jingle has a file, else the
   * synthesized effect.
   */
  sound(name: SeName): void {
    const key = SE_JINGLE[name];
    const e = key && this.provider.has('jingle', key) ? this.provider.one('jingle', key) : undefined;
    if (key && e) this.audio?.jingle({ key, url: this.provider.url(e.file), file: e.file });
    else this.audio?.se?.(name);
  }

  /**
   * A moment's jingle event (T18-01, `content/ui/feel.json`): the user's or the game's file when there
   * is one, else the synthesized effect it stands for (`JINGLE_SE`), else a tap.
   * @see docs/06_ui_ux.md §3.3
   */
  soundEvent(key: string): void {
    const e = this.provider.has('jingle', key) ? this.provider.one('jingle', key) : undefined;
    if (e) this.audio?.jingle({ key, url: this.provider.url(e.file), file: e.file });
    else this.audio?.se?.(JINGLE_SE[key] ?? 'tap');
  }

  /** The screen turned (or the window changed shape): the background is chosen again for it (AS-12). */
  setScreen(screen: Orientation): void {
    if (screen === this.screen) return;
    this.screen = screen;
    this.bgName = undefined;
    this.apply();
  }

  /**
   * The imported assets changed (AS-13): the background is chosen again, and the music when its
   * key's files changed.
   */
  setUserAssets(rows: readonly UserAssetRow[], url: UserAssetUrl): void {
    const music = this.snapshot.music;
    const before = music !== undefined ? this.provider.manifest.bgm[music]?.map((e) => e.file).join('|') : undefined;
    this.provider.setUserAssets(rows, url);
    const after = music !== undefined ? this.provider.manifest.bgm[music]?.map((e) => e.file).join('|') : undefined;
    if (before !== after) {
      const { music: _gone, ...rest } = this.snapshot;
      this.snapshot = rest;
    }
    this.bgName = undefined;
    this.apply();
  }

  /** A file failed to load: never again in the session, and the scene is chosen again. */
  fail(file: string): void {
    this.provider.fail(file);
    if (this.snapshot.background?.file === file) this.bgName = undefined;
    if (
      this.snapshot.music !== undefined &&
      this.provider.manifest.bgm[this.snapshot.music]?.some((e) => e.file === file)
    ) {
      const { music: _gone, ...rest } = this.snapshot;
      this.snapshot = rest;
    }
    this.apply();
  }

  /** The scene shown now (for `useSyncExternalStore`). */
  readonly getSnapshot = (): SceneSnapshot => this.snapshot;

  readonly subscribe = (f: () => void): (() => void) => {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  };

  private top(): Layer | undefined {
    let best: Layer | undefined;
    for (const l of this.layers.values())
      if (!best || l.priority > best.priority || (l.priority === best.priority && l.seq > best.seq))
        best = l;
    return best;
  }

  private apply(): void {
    const top = this.top();
    const next: {
      scene?: string;
      background?: NonNullable<SceneSnapshot['background']>;
      music?: string;
    } = {};
    if (this.snapshot.music !== undefined) next.music = this.snapshot.music;
    if (!top) {
      this.bgName = undefined;
      this.set(next);
      return;
    }
    next.scene = top.key;
    const names = sceneAssets(top.key, top.ctx, this.provider.scenes);
    // The background: chosen again only when its name changes (the alternates turn per showing).
    if (names.bg === undefined) {
      this.bgName = undefined;
    } else if (names.bg === this.bgName) {
      if (this.snapshot.background) next.background = this.snapshot.background;
    } else {
      const r = this.provider.background(names.bg, this.screen);
      this.bgName = names.bg;
      if (r.kind === 'asset')
        next.background = { key: r.key, url: this.provider.url(r.entry.file), file: r.entry.file, fit: r.fit };
    }
    if (names.bgm !== undefined) {
      const r = this.provider.music(names.bgm, this.snapshot.music);
      if (r.kind === 'asset') {
        next.music = r.key;
        this.audio?.music({ key: r.key, url: this.provider.url(r.entry.file), file: r.entry.file });
      } else if (r.kind === 'silence') {
        delete next.music;
        this.audio?.music(null);
      }
    }
    this.set(next);
  }

  private set(next: SceneSnapshot): void {
    const a = this.snapshot;
    if (
      a.scene === next.scene &&
      a.music === next.music &&
      a.background?.file === next.background?.file &&
      a.background?.url === next.background?.url &&
      a.background?.fit === next.background?.fit
    )
      return;
    this.snapshot = next;
    for (const f of this.listeners) f();
  }
}

/** The app's director. */
export const director = new SceneDirector();
