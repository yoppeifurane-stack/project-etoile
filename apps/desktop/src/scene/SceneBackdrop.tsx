/**
 * The background behind the stage (docs/12 §7): the picture the director chose (cover, or on a
 * landscape screen a portrait picture at full height with blurred sides, AS-12), crossfaded in over
 * 0.6 s when it changes (at once with reduced motion), or the gradient. A picture that fails to load
 * is reported and the director chooses again.
 * @see docs/12_assets.md §6, §7
 */
import { useEffect, useRef, useState } from 'react';
import { director } from './director.ts';

/** The crossfade (ms). */
export const BACKDROP_FADE = 600;

interface Layer {
  readonly id: number;
  readonly css: string;
  readonly file?: string;
  readonly url?: string;
  readonly fit?: 'cover' | 'pillar';
}

export function SceneBackdrop({ css, file, url, fit }: { css: string; file?: string | undefined; url?: string | undefined; fit?: 'cover' | 'pillar' | undefined }) {
  const next = useRef(1);
  const layer = (id: number): Layer => ({ id, css, ...(file ? { file } : {}), ...(url ? { url } : {}), ...(fit ? { fit } : {}) });
  const [layers, setLayers] = useState<Layer[]>(() => [layer(0)]);
  useEffect(() => {
    setLayers((ls) => {
      if (ls.at(-1)?.css === css) return ls;
      return [...ls.slice(-1), layer(next.current++)];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [css, file, url, fit]);
  useEffect(() => {
    if (layers.length < 2) return;
    const timer = setTimeout(() => setLayers((ls) => ls.slice(-1)), BACKDROP_FADE + 50);
    return () => clearTimeout(timer);
  }, [layers]);
  return (
    <div className="stage-backdrop" aria-hidden="true">
      {layers.map((l, i) => (
        <div
          key={l.id}
          className={i === 0 && layers.length > 1 ? 'backdrop-layer' : 'backdrop-layer backdrop-in'}
          data-fit={l.url ? (l.fit ?? 'cover') : undefined}
          style={l.url && l.fit === 'pillar' ? undefined : { background: l.css }}
        >
          {/* A portrait picture on a landscape screen (AS-12): at full height in the middle, the
              sides the same picture blurred and darker. */}
          {l.url && l.fit === 'pillar' && (
            <>
              <div className="backdrop-fill" style={{ backgroundImage: `url("${l.url}")` }} />
              <div className="backdrop-pillar" style={{ background: l.css }} />
            </>
          )}
          {l.url && l.file && <img className="backdrop-probe" src={l.url} alt="" onError={() => director.fail(l.file!)} />}
        </div>
      ))}
    </div>
  );
}
