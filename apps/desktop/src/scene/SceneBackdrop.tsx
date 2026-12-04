/**
 * The background behind the stage (docs/12 §7): the picture the director chose, crossfaded in over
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
}

export function SceneBackdrop({ css, file, url }: { css: string; file?: string | undefined; url?: string | undefined }) {
  const next = useRef(1);
  const [layers, setLayers] = useState<Layer[]>(() => [{ id: 0, css, ...(file ? { file } : {}), ...(url ? { url } : {}) }]);
  useEffect(() => {
    setLayers((ls) => {
      if (ls.at(-1)?.css === css) return ls;
      return [...ls.slice(-1), { id: next.current++, css, ...(file ? { file } : {}), ...(url ? { url } : {}) }];
    });
  }, [css, file, url]);
  useEffect(() => {
    if (layers.length < 2) return;
    const timer = setTimeout(() => setLayers((ls) => ls.slice(-1)), BACKDROP_FADE + 50);
    return () => clearTimeout(timer);
  }, [layers]);
  return (
    <div className="stage-backdrop" aria-hidden="true">
      {layers.map((l, i) => (
        <div key={l.id} className={i === 0 && layers.length > 1 ? 'backdrop-layer' : 'backdrop-layer backdrop-in'} style={{ background: l.css }}>
          {l.url && l.file && <img className="backdrop-probe" src={l.url} alt="" onError={() => director.fail(l.file!)} />}
        </div>
      ))}
    </div>
  );
}
