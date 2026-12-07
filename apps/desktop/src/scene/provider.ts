/**
 * AssetProvider (docs/12 §7): the manifest bundled with the app, the file URLs, the fallbacks and
 * the files that failed to load (not used again in the session). No network (rule 8): the files are
 * in the app (`public/assets/`).
 * @see docs/12_assets.md §6, §7
 */
import {
  bgCandidates, newResolveState, markFailed, parseName, resolveBg, resolveBgm, resolveOne,
  type BgResult, type BgmResult, type Orientation, type Manifest, type ManifestEntry, type Prompts, type ResolveState, type Scenes, type Vocabulary,
} from '@etoile/assets';
import manifestJson from '../../../../content/assets/manifest.generated.json';
import vocabularyJson from '../../../../content/assets/vocabulary.json';
import scenesJson from '../../../../content/assets/scenes.json';
import promptsJson from '../../../../content/assets/prompts.json';

export class AssetProvider {
  readonly manifest: Manifest;
  readonly vocabulary: Vocabulary;
  readonly scenes: Scenes;
  readonly prompts: Prompts;
  /** Where `public/assets/` is served (the app's own origin). */
  readonly base: string;
  readonly state: ResolveState = newResolveState();

  constructor(opts: { manifest?: Manifest; base?: string } = {}) {
    // The layout check (AS-12) may put a made-up manifest on the page before the app starts.
    const test = (globalThis as { __etoileAssetManifest?: Manifest }).__etoileAssetManifest;
    this.manifest = opts.manifest ?? test ?? (manifestJson as unknown as Manifest);
    this.vocabulary = vocabularyJson as unknown as Vocabulary;
    this.scenes = scenesJson as unknown as Scenes;
    this.prompts = promptsJson as unknown as Prompts;
    this.base = opts.base ?? `${import.meta.env.BASE_URL ?? '/'}assets/`;
  }

  /** The URL of a manifest path (`bg/stadium_night.webp`). */
  url(file: string): string {
    return `${this.base}${file}`;
  }

  /** A file that could not be loaded: skipped from now on. */
  fail(file: string): void {
    markFailed(this.state, file);
  }

  /**
   * A background by its name (`place_time[_weather]`) for the screen's shape (AS-12: portrait
   * first on a phone, `_wide` first on a landscape screen); the gradient when nothing fits.
   */
  background(name: string, screen: Orientation = 'landscape'): BgResult {
    const p = parseName('bg', `${name}.webp`, this.vocabulary);
    if (!p.ok) return { kind: 'gradient' };
    return resolveBg(this.manifest, this.vocabulary, this.state, p.parts.location!, p.parts.time!, p.parts.weather ?? '', screen);
  }

  /**
   * A place's picture for a small card (T12-17, the outing's spots): the first usable file of the
   * place's fallbacks, without moving any rotation; undefined for none (the card uses the gradient).
   */
  thumb(location: string, time: string): string | undefined {
    for (const key of bgCandidates(location, time, '', this.vocabulary)) {
      const e = (this.manifest.bg[key] ?? []).find((x) => !this.state.failed.has(x.file));
      if (e) return this.url(e.file);
    }
    return undefined;
  }

  /** Music by its name (`scene[_mood]`), given the key playing now. */
  music(name: string, current: string | undefined): BgmResult {
    const p = parseName('bgm', `${name}.mp3`, this.vocabulary);
    if (!p.ok) return current !== undefined ? { kind: 'keep' } : { kind: 'silence' };
    return resolveBgm(this.manifest, this.vocabulary, this.state, p.parts.scene!, p.parts.mood ?? '', current);
  }

  /** Whether there is a file for the event (without moving on its rotation; T12-02). */
  has(kind: 'jingle' | 'fx', name: string): boolean {
    return (this.manifest[kind][name]?.length ?? 0) > 0;
  }

  /** A jingle or an effect by its event. */
  one(kind: 'jingle' | 'fx', name: string): ManifestEntry | undefined {
    return resolveOne(this.manifest[kind], this.state, name, kind);
  }
}
