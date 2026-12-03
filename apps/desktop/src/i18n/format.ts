/** Display helpers on top of `t` (docs/06). */
import { t } from './index.ts';

/** A turn code (O1–O8, P1, W1–W18, PO1–PO4; docs/08) as shown to the player. */
export function formatTurn(code: string): string {
  const m = /^(O|P|W|PO)(\d+)$/.exec(code);
  if (!m) return code;
  const n = Number(m[2]);
  switch (m[1]) {
    case 'O':
      return t('turn.offseason', { n });
    case 'P':
      return t('turn.preseason');
    case 'W':
      return t('turn.week', { n });
    default:
      return n >= 1 && n <= 4 ? t(`turn.playoff${n as 1 | 2 | 3 | 4}`) : code;
  }
}

/** An ISO time as local date and time (minutes). */
export function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** W-L (W-L-T when there are ties). */
export function formatRecord(w: number, l: number, ties: number): string {
  return ties > 0 ? t('record.wlt', { w, l, t: ties }) : t('record.wl', { w, l });
}
