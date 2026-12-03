/**
 * A player's generated portrait (docs/11 §6; T3-11): the SVG from `core` shown as an image.
 * Imported pictures (T3-12) take its place when there are any (docs/11 §1).
 * @see docs/11_art_pipeline.md §1, §6
 */
import { useMemo } from 'react';
import { portraitSvg, type Appearance, type Expression, type Uniform } from '@etoile/core';
import type { ClubRef } from '../ipc/protocol.ts';

export function Portrait({
  seed,
  appearance,
  club,
  jersey,
  size = 120,
  uniform,
  expression,
  label,
}: {
  seed: number;
  appearance: Appearance;
  club: Pick<ClubRef, 'colors'>;
  jersey?: number;
  /** Width in pixels (the height follows, 120 × 140). */
  size?: number;
  uniform?: Uniform;
  expression?: Expression;
  /** Alternative text (empty = decorative). */
  label?: string;
}) {
  const src = useMemo(
    () =>
      `data:image/svg+xml;utf8,${encodeURIComponent(
        portraitSvg({
          seed,
          appearance,
          colors: club.colors,
          ...(jersey !== undefined ? { jersey } : {}),
          ...(uniform ? { uniform } : {}),
          ...(expression ? { expression } : {}),
        }),
      )}`,
    [seed, appearance, club.colors, jersey, uniform, expression],
  );
  return (
    <img
      className="portrait-img"
      src={src}
      width={size}
      height={Math.round((size * 140) / 120)}
      alt={label ?? ''}
    />
  );
}
