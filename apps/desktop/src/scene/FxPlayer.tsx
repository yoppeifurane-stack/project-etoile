/**
 * FxPlayer (docs/12 §7): an effect over the screen, played once without sound; a text banner when
 * there is no video or the OS asks for reduced motion. It never takes a click (the game goes on).
 * @see docs/12_assets.md §7
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { t, type MessageKey } from '../i18n/index.ts';
import { director, type FxSink } from './director.ts';
import { isLibraryUrl } from './userAssets.ts';

type Fx = Parameters<FxSink['play']>[0] & { readonly id: number };

/** How long a banner stays (ms); a video that does not end is cut after this too. */
export const BANNER_MS = 1800;
export const VIDEO_MAX_MS = 8000;

/** The effects waiting (at most three: a burst of moments does not pile up). */
class FxQueue implements FxSink {
  private items: Fx[] = [];
  private next = 1;
  private readonly listeners = new Set<() => void>();
  play(fx: Parameters<FxSink['play']>[0]): void {
    if (this.items.length >= 3) return;
    this.items = [...this.items, { ...fx, id: this.next++ }];
    this.emit();
  }
  done(id: number): void {
    this.items = this.items.filter((x) => x.id !== id);
    this.emit();
  }
  readonly get = (): readonly Fx[] => this.items;
  readonly subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  };
  private emit(): void {
    for (const f of this.listeners) f();
  }
}

export const fxQueue = new FxQueue();
director.fx = fxQueue;

/** The moments shown in gold (docs/06 §3.1, T7-03): an ability learned, a title. */
export const GOLD_FX: ReadonlySet<string> = new Set(['ability', 'champion']);

function reducedMotion(): boolean {
  try {
    if (typeof document !== 'undefined' && document.documentElement.dataset['motion'] === 'reduce')
      return true;
    return (
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

/**
 * An imported video (AS-13) is read whole into a blob first: the library's protocol answers
 * without byte ranges, which a WebView's video player may ask for. The app's files play directly.
 */
export function usePlayableUrl(url: string | undefined): string | undefined {
  const library = url !== undefined && isLibraryUrl(url);
  const [blob, setBlob] = useState<{ from: string; url: string } | null>(null);
  useEffect(() => {
    if (!library || !url) return;
    let alive = true;
    let made: string | undefined;
    void fetch(url)
      .then((r) => r.blob())
      .then((b) => {
        if (!alive) return;
        made = URL.createObjectURL(b);
        setBlob({ from: url, url: made });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [library, url]);
  if (!library) return url;
  return blob?.from === url ? blob.url : undefined;
}

export function FxPlayer() {
  const items = useSyncExternalStore(fxQueue.subscribe, fxQueue.get, fxQueue.get);
  const fx = items[0];
  const [failed, setFailed] = useState<number | null>(null);
  const src = usePlayableUrl(fx?.url);
  const video = fx?.url && !reducedMotion() && failed !== fx.id;
  useEffect(() => {
    if (!fx) return;
    const timer = setTimeout(() => fxQueue.done(fx.id), video ? VIDEO_MAX_MS : BANNER_MS);
    return () => clearTimeout(timer);
  }, [fx, video]);
  if (!fx) return null;
  return (
    <div className="fx-overlay" aria-live="polite">
      {video ? (
        <video
          className="fx-video"
          src={src}
          poster={fx.poster}
          autoPlay
          muted
          playsInline
          onEnded={() => fxQueue.done(fx.id)}
          onError={() => {
            if (fx.file) director.fail(fx.file);
            setFailed(fx.id);
          }}
        />
      ) : (
        <p className={GOLD_FX.has(fx.key) ? 'fx-banner fx-gold' : 'fx-banner'} role="status">
          {t(`fx.${fx.key}` as MessageKey)}
          {fx.detail && <span className="fx-sub">{fx.detail}</span>}
        </p>
      )}
    </div>
  );
}
