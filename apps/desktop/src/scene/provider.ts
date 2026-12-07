/**
 * AssetProvider (docs/12 §7): the manifest bundled with the app joined with the assets the user
 * imported (AS-13, first for their key), the file URLs, the fallbacks and the files that failed to
 * load (not used again in the session). No network (rule 8): the app's files are in the app
 * (`public/assets/`), the imported ones in the user's art library (`etoile-art://`).
 * @see docs/12_assets.md §6, §7, §10
 */
import {
  bgCandidates, newResolveState, markFailed, parseName, resolveBg, resolveBgm, resolveOne,
  withUserAssets,
  type BgResult, type BgmResult, type UserAssetRow, type UserAssetUrl, type Orientation, type Manifest, type ManifestEntry, type Prompts, type ResolveState, type Scenes, type Vocabulary,
} from '@etoile/assets';
import manifestJson from '../../../../content/assets/manifest.generated.json';
import vocabularyJson from '../../../../content/assets/vocabulary.json';
import scenesJson from '../../../../content/assets/scenes.json';
import promptsJson from '../../../../content/assets/prompts.json';

export class AssetProvider {
  /** The bundled manifest joined with the imported assets (`setUserAssets`). */
  manifest: Manifest;
  /** The bundled manifest alone (the app's standard). */
  readonly standard: Manifest;
  /** The imported assets (AS-13). */
  user: readonly UserAssetRow[] = [];
  readonly vocabulary: Vocabulary;
  readonly scenes: Scenes;
  readonly prompts: Prompts;
  /** Where `public/assets/` is served (the app's own origin). */
  readonly base: string;
  readonly state: ResolveState = newResolveState();

  constructor(opts: { manifest?: Manifest; base?: string } = {}) {
    // The layout check (AS-12) may put a made-up manifest on the page before the app starts.
    const test = (globalThis as { __etoileAssetManifest?: Manifest }).__etoileAssetManifest;
    this.standard = opts.manifest ?? test ?? (manifestJson as unknown as Manifest);
    this.manifest = this.standard;
    this.vocabulary = vocabularyJson as unknown as Vocabulary;
    this.scenes = scenesJson as unknown as Scenes;
    this.prompts = promptsJson as unknown as Prompts;
    this.base = opts.base ?? `${import.meta.env.BASE_URL ?? '/'}assets/`;
  }

  /**
   * The imported assets (AS-13, the art library's list): joined before the app's files of their
   * key. `url` gives an imported file's address.
   */
  setUserAssets(rows: readonly UserAssetRow[], url: UserAssetUrl): void {
    this.user = rows;
    this.manifest = withUserAssets(this.standard, rows, url);
  }

  /** The URL of a manifest path (`bg/stadium_night.webp`); an imported file's URL as it is. */
  url(file: string): string {
    return /^[a-z][a-z0-9+.-]*:/i.test(file) ? file : `${this.base}${file}`;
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
