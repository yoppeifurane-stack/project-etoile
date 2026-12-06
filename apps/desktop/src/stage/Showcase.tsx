/**
 * A generated portrait as a showpiece (T11-03, docs/06 §4.0): she stands in a light of her own
 * colour (a halo, slow rays, a few sparkles) with her name on a plate, instead of in the flat team
 * square. Imported pictures are shown as they are; this is for the picture made when there is none.
 * @see docs/06_ui_ux.md §4.0
 */
import type { CSSProperties, ReactNode } from 'react';
import { accentOf } from '../ui/accent.ts';

export function Showcase({ seed, name, className = 'stage-portrait', children }: { seed: number; name: string; className?: string; children: ReactNode }) {
  return (
    <span className={`${className} showcase`} style={{ '--accent': accentOf(seed) } as CSSProperties}>
      <span className="showcase-light" aria-hidden="true">
        <span className="showcase-rays" />
        <span className="showcase-sparkles" />
      </span>
      {children}
      <span className="showcase-plate" aria-hidden="true">
        {name}
      </span>
    </span>
  );
}
