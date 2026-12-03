/**
 * The automatic check of an imported picture (docs/11 §4.1 ②): the format (PNG, JPEG, WebP),
 * the size (at most 8192 px and 30 MB), a short side that is not too small, and whether it has
 * a transparent background. Only the file header is read, so the check is instant; the desktop
 * app decodes the picture again in Rust when it stores it.
 * @see docs/11_art_pipeline.md §4.1
 */

export type ArtFormat = 'png' | 'jpeg' | 'webp';

export interface ImageInfo {
  readonly format: ArtFormat;
  readonly width: number;
  readonly height: number;
  /** The file can hold transparency (an alpha channel or a transparent colour). */
  readonly hasAlpha: boolean;
}

/** docs/11 §4.1 ②. */
export const ART_LIMITS = {
  maxSide: 8192,
  maxBytes: 30 * 1024 * 1024,
  /** Shorter than this cannot make a sharp card (an error). */
  minShortSide: 256,
  /** docs/11 §3: a short side of 1024 px or more is recommended (a warning below). */
  recommendedShortSide: 1024,
} as const;

const u16be = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;
const u32be = (b: Uint8Array, i: number) => u16be(b, i) * 65536 + u16be(b, i + 2);
const u16le = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);
const u24le = (b: Uint8Array, i: number) => u16le(b, i) + b[i + 2]! * 65536;
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

function png(b: Uint8Array): ImageInfo | undefined {
  if (b.length < 33 || ascii(b, 12, 4) !== 'IHDR') return undefined;
  const colorType = b[25]!;
  let alpha = colorType === 4 || colorType === 6;
  // A tRNS chunk before the image data makes a colour transparent.
  for (let i = 8; !alpha && i + 8 <= b.length;) {
    const len = u32be(b, i);
    const type = ascii(b, i + 4, 4);
    if (type === 'tRNS') alpha = true;
    if (type === 'IDAT' || type === 'IEND') break;
    i += 12 + len;
  }
  return { format: 'png', width: u32be(b, 16), height: u32be(b, 20), hasAlpha: alpha };
}

function jpeg(b: Uint8Array): ImageInfo | undefined {
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return undefined;
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    const len = u16be(b, i + 2);
    // SOF0–SOF15 except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { format: 'jpeg', width: u16be(b, i + 7), height: u16be(b, i + 5), hasAlpha: false };
    i += 2 + len;
  }
  return undefined;
}

function webp(b: Uint8Array): ImageInfo | undefined {
  if (b.length < 30) return undefined;
  const chunk = ascii(b, 12, 4);
  if (chunk === 'VP8X')
    return {
      format: 'webp',
      width: u24le(b, 24) + 1,
      height: u24le(b, 27) + 1,
      hasAlpha: (b[20]! & 0x10) !== 0,
    };
  if (chunk === 'VP8L' && b[20] === 0x2f) {
    const bits = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24);
    return {
      format: 'webp',
      width: (bits & 0x3fff) + 1,
      height: ((bits >>> 14) & 0x3fff) + 1,
      hasAlpha: ((bits >>> 28) & 1) === 1,
    };
  }
  if (chunk === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a)
    return {
      format: 'webp',
      width: u16le(b, 26) & 0x3fff,
      height: u16le(b, 28) & 0x3fff,
      hasAlpha: false,
    };
  return undefined;
}

/** The format, size and transparency from the file header, or undefined (not a picture we read). */
export function inspectImage(b: Uint8Array): ImageInfo | undefined {
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return png(b);
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) return jpeg(b);
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return webp(b);
  return undefined;
}

export type ImageIssue =
  | { readonly level: 'error'; readonly code: 'FORMAT' }
  | { readonly level: 'error'; readonly code: 'TOO_LARGE_BYTES'; readonly bytes: number }
  | { readonly level: 'error'; readonly code: 'TOO_LARGE_SIDE'; readonly side: number }
  | { readonly level: 'error'; readonly code: 'TOO_SMALL'; readonly side: number }
  | { readonly level: 'warning'; readonly code: 'SMALL'; readonly side: number }
  | { readonly level: 'info'; readonly code: 'ALPHA' }
  | { readonly level: 'info'; readonly code: 'OPAQUE' };

/** The check's findings (docs/11 §4.1 ②); any error stops the import. */
export function checkImage(
  bytes: number,
  info: ImageInfo | undefined,
): { info?: ImageInfo; issues: ImageIssue[] } {
  if (!info) return { issues: [{ level: 'error', code: 'FORMAT' }] };
  const issues: ImageIssue[] = [];
  const long = Math.max(info.width, info.height);
  const short = Math.min(info.width, info.height);
  if (bytes > ART_LIMITS.maxBytes) issues.push({ level: 'error', code: 'TOO_LARGE_BYTES', bytes });
  if (long > ART_LIMITS.maxSide)
    issues.push({ level: 'error', code: 'TOO_LARGE_SIDE', side: long });
  if (short < ART_LIMITS.minShortSide)
    issues.push({ level: 'error', code: 'TOO_SMALL', side: short });
  else if (short < ART_LIMITS.recommendedShortSide)
    issues.push({ level: 'warning', code: 'SMALL', side: short });
  issues.push({ level: 'info', code: info.hasAlpha ? 'ALPHA' : 'OPAQUE' });
  return { info, issues };
}
