/**
 * The crop editor (docs/11 §4.1 ③): the ICON (circle) and CARD (3:4) frames over the picture,
 * moved by dragging (or the arrow keys) and sized with the slider (or the wheel). Marking the
 * face centre once places both frames. Everything is cut on screen; the files are made in Rust
 * when the crops are saved (docs/11 §7.2).
 * @see docs/11_art_pipeline.md §4.1
 */
import { useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from 'react';
import {
  CROP_ASPECT,
  clampCrop,
  initialCrops,
  moveCrop,
  zoomCrop,
  type Crop,
  type CropSlot,
  type Focal,
} from '@etoile/core';
import { t } from '../i18n/index.ts';
import { useArt, wholeUrl, type ArtAsset } from './library.ts';

/** The frames being edited. */
export interface CropDraft {
  readonly focal: Focal;
  readonly ICON: Crop;
  readonly CARD: Crop;
}

type Tool = CropSlot | 'FOCAL';
const TOOLS: readonly Tool[] = ['FOCAL', 'ICON', 'CARD'];

/** The stage fits in this square. */
const STAGE = 440;
/** One arrow key press moves a frame by this share of the picture. */
const KEY_STEP = 0.01;
const ZOOM_STEP = 1.08;

export function CropEditor({
  asset,
  value,
  onChange,
}: {
  asset: ArtAsset;
  value: CropDraft;
  onChange: (v: CropDraft) => void;
}) {
  const lib = useArt();
  const [tool, setTool] = useState<Tool>('FOCAL');
  const drag = useRef<{ x: number; y: number; crop: Crop; id: number } | null>(null);
  const { width: W, height: H } = asset;
  const scale = Math.min(STAGE / W, STAGE / H);
  const sw = Math.round(W * scale);
  const sh = Math.round(H * scale);
  const slot: CropSlot = tool === 'FOCAL' ? 'ICON' : tool;
  const aspect = CROP_ASPECT[slot];

  const set = (s: CropSlot, c: Crop) => onChange({ ...value, [s]: c });
  const markFocal = (fx: number, fy: number) => {
    const focal: Focal = [Math.min(1, Math.max(0, fx)), Math.min(1, Math.max(0, fy))];
    onChange({ focal, ...initialCrops(W, H, focal) });
  };
  const zoom = (factor: number) => set(slot, zoomCrop(value[slot], factor, W, H, aspect));

  const local = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - r.left) / sw, (e.clientY - r.top) / sh] as const;
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (tool === 'FOCAL') {
      const [fx, fy] = local(e);
      markFocal(fx, fy);
      return;
    }
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, crop: value[slot], id: e.pointerId };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    set(slot, moveCrop(d.crop, (e.clientX - d.x) / sw, (e.clientY - d.y) / sh, W, H, aspect));
  };
  const onPointerUp = () => {
    drag.current = null;
  };
  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (tool !== 'FOCAL') zoom(e.deltaY > 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, readonly [number, number]> = {
      ArrowLeft: [-KEY_STEP, 0],
      ArrowRight: [KEY_STEP, 0],
      ArrowUp: [0, -KEY_STEP],
      ArrowDown: [0, KEY_STEP],
    };
    const s = step[e.key];
    if (s && tool === 'FOCAL') markFocal(value.focal[0] + s[0], value.focal[1] + s[1]);
    else if (s) set(slot, moveCrop(value[slot], s[0], s[1], W, H, aspect));
    else if (e.key === '+' || e.key === '=') zoom(1 / ZOOM_STEP);
    else if (e.key === '-') zoom(ZOOM_STEP);
    else return;
    e.preventDefault();
  };

  // The slider: the frame's height as a share of the largest that fits (10–100 %).
  const maxH = Math.min(1, W / aspect / H);
  const sizePct = Math.round((value[slot].h / maxH) * 100);
  const onSize = (pct: number) => {
    const h = (pct / 100) * maxH;
    const c = value[slot];
    const w = (h * H * aspect) / W;
    set(slot, clampCrop({ x: c.x + (c.w - w) / 2, y: c.y + (c.h - h) / 2, w, h }, W, H, aspect));
  };

  const box = (c: Crop) => ({ x: c.x * sw, y: c.y * sh, w: c.w * sw, h: c.h * sh });
  const icon = box(value.ICON);
  const card = box(value.CARD);
  const active = box(value[slot]);
  const hole =
    slot === 'ICON'
      ? `M${active.x} ${active.y + active.h / 2}a${active.w / 2} ${active.h / 2} 0 1 0 ${active.w} 0a${active.w / 2} ${active.h / 2} 0 1 0 ${-active.w} 0z`
      : `M${active.x} ${active.y}h${active.w}v${active.h}h${-active.w}z`;

  return (
    <div className="crop-editor">
      <div role="radiogroup" aria-label={t('visual.crop.tool')} className="tabs">
        {TOOLS.map((x) => (
          <button
            key={x}
            type="button"
            role="radio"
            aria-checked={tool === x}
            onClick={() => setTool(x)}
          >
            {t(`visual.crop.tool.${x}`)}
          </button>
        ))}
      </div>
      <p className="help">{t(`visual.crop.help.${tool}`)}</p>
      <div
        className={`crop-stage tool-${tool}`}
        style={{ width: sw, height: sh }}
        tabIndex={0}
        role="application"
        aria-label={t('visual.crop.stage')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onKeyDown={onKeyDown}
      >
        <img src={wholeUrl(lib, asset.hash)} width={sw} height={sh} alt="" draggable={false} />
        <svg width={sw} height={sh} viewBox={`0 0 ${sw} ${sh}`} aria-hidden="true">
          <path d={`M0 0h${sw}v${sh}h${-sw}z${hole}`} fillRule="evenodd" fill="rgba(0,0,0,0.45)" />
          <rect
            className={slot === 'CARD' ? 'frame active' : 'frame'}
            x={card.x}
            y={card.y}
            width={card.w}
            height={card.h}
          />
          <ellipse
            className={slot === 'ICON' ? 'frame active' : 'frame'}
            cx={icon.x + icon.w / 2}
            cy={icon.y + icon.h / 2}
            rx={icon.w / 2}
            ry={icon.h / 2}
          />
          <g
            className="focal"
            transform={`translate(${value.focal[0] * sw} ${value.focal[1] * sh})`}
          >
            <circle r="7" />
            <path d="M-12 0h24M0 -12v24" />
          </g>
        </svg>
      </div>
      {tool !== 'FOCAL' && (
        <label className="crop-size">
          {t('visual.crop.size')}
          <input
            type="range"
            min={10}
            max={100}
            value={Math.min(100, Math.max(10, sizePct))}
            onChange={(e) => onSize(Number(e.target.value))}
          />
        </label>
      )}
    </div>
  );
}
