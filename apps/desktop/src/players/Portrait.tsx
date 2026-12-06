/**
 * A player's picture (docs/11 §1; T3-11, T3-12): the imported picture of the slot (or another
 * slot of the same player), else the generated portrait (the SVG from `core`), else a silhouette
 * if even that fails. The screen is never blank.
 * @see docs/11_art_pipeline.md §1, §3.1, §6
 */
import { useMemo, useState } from 'react';
import {
  artFor,
  portraitSvg,
  type Appearance,
  type Expression,
  type PlayerArt,
  type Uniform,
} from '@etoile/core';
import type { ClubRef } from '../ipc/protocol.ts';
import { ArtImage } from '../art/ArtImage.tsx';
import { Showcase } from '../stage/Showcase.tsx';

/** ③ The last resort (docs/11 §1). */
const SILHOUETTE = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 140"><rect width="120" height="140" fill="#d9dde3"/><circle cx="60" cy="52" r="26" fill="#9aa3ad"/><path d="M14 140c4-34 24-50 46-50s42 16 46 50z" fill="#9aa3ad"/></svg>',
)}`;

export function Portrait({
  seed,
  appearance,
  club,
  jersey,
  size = 120,
  uniform,
  expression,
  label,
  backdrop = true,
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
  /** The team-colour square behind her; off on a showpiece that lays its own light (T11-03). */
  backdrop?: boolean;
}) {
  const src = useMemo(() => {
    try {
      return `data:image/svg+xml;utf8,${encodeURIComponent(
        portraitSvg({
          seed,
          appearance,
          colors: club.colors,
          ...(jersey !== undefined ? { jersey } : {}),
          ...(uniform ? { uniform } : {}),
          ...(expression ? { expression } : {}),
          ...(backdrop ? {} : { backdrop: false }),
        }),
      )}`;
    } catch {
      return SILHOUETTE;
    }
  }, [seed, appearance, club.colors, jersey, uniform, expression, backdrop]);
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

/** A player as the picture components need them. */
export interface Pictured {
  readonly portrait: { readonly seed: number; readonly appearance: Appearance };
  readonly art?: PlayerArt | undefined;
  readonly jersey?: number | undefined;
}

/**
 * The picture of a slot (docs/11 §3.1): ICON a circle `size` wide, CARD 3:4. Without an imported
 * picture, or when its file is missing, the generated portrait.
 */
export function PlayerPicture({
  p,
  slot,
  club,
  size,
  label,
  live = false,
  showcase,
}: {
  p: Pictured;
  slot: 'ICON' | 'CARD';
  club: Pick<ClubRef, 'colors'>;
  size: number;
  label?: string;
  live?: boolean;
  /** Her name: without her picture, the generated one stands in her own light with the name plate (T11-03). */
  showcase?: string;
}) {
  const art = artFor(p.art, slot);
  const [failed, setFailed] = useState<string | null>(null);
  const key = art ? `${art.hash}:${JSON.stringify(art.crop)}` : '';
  if (art && failed !== key) {
    // A crop from another slot has another shape: show that picture whole, centred on the face.
    const own = p.art?.[slot] === art;
    const height = slot === 'ICON' ? size : Math.round((size * 4) / 3);
    return (
      <span
        className={`player-picture slot-${slot}`}
        style={{
          background: `linear-gradient(160deg, ${club.colors.primary}, ${club.colors.secondary})`,
          borderRadius: slot === 'ICON' ? '50%' : undefined,
        }}
      >
        <ArtImage
          hash={art.hash}
          crop={own ? art.crop : null}
          focal={art.focal ?? p.art?.MAIN?.focal}
          width={size}
          height={height}
          round={slot === 'ICON'}
          live={live}
          label={label ?? ''}
          onError={() => setFailed(key)}
        />
      </span>
    );
  }
  const portrait = (
    <Portrait
      seed={p.portrait.seed}
      appearance={p.portrait.appearance}
      club={club}
      {...(p.jersey !== undefined ? { jersey: p.jersey } : {})}
      size={size}
      {...(label !== undefined ? { label } : {})}
      backdrop={showcase === undefined}
    />
  );
  return showcase === undefined ? portrait : <Showcase seed={p.portrait.seed} name={showcase} className="card-showcase">{portrait}</Showcase>;
}
