/**
 * A library picture in a frame (docs/11 §3.1, §7.2; T3-12). With a crop, the desktop app asks
 * Rust for the cut and shrunk file; the browser preview and the crop editor's live previews cut
 * the original on screen instead (no file is made while a frame is being dragged).
 * @see docs/11_art_pipeline.md §3.1, §7.2
 */
import { artWidthFor, cropVariant, type Crop, type Focal } from '@etoile/core';
import { useArt, wholeUrl } from './library.ts';

export function ArtImage({
  hash,
  crop,
  focal,
  width,
  height,
  round = false,
  live = false,
  label = '',
  onError,
}: {
  hash: string;
  crop: Crop | null;
  /** Where to centre a picture without a crop (the face). */
  focal?: Focal | undefined;
  width: number;
  height: number;
  round?: boolean;
  /** Cut on screen (the crop editor's previews). */
  live?: boolean;
  label?: string;
  onError?: () => void;
}) {
  const lib = useArt();
  const radius = round ? '50%' : undefined;
  if (crop && (live || !lib.servesCrops)) {
    const w = width / crop.w;
    const h = height / crop.h;
    return (
      <span
        className="art-frame"
        role={label ? 'img' : undefined}
        aria-label={label || undefined}
        style={{ width, height, borderRadius: radius }}
      >
        <img
          src={wholeUrl(lib, hash)}
          alt=""
          draggable={false}
          onError={onError}
          style={{ width: w, height: h, left: -crop.x * w, top: -crop.y * h }}
        />
      </span>
    );
  }
  return (
    <img
      className="art-img"
      src={crop ? lib.url(hash, cropVariant(crop, artWidthFor(width))) : wholeUrl(lib, hash)}
      width={width}
      height={height}
      alt={label}
      draggable={false}
      onError={onError}
      style={{
        borderRadius: radius,
        objectPosition: focal ? `${focal[0] * 100}% ${focal[1] * 100}%` : undefined,
      }}
    />
  );
}
