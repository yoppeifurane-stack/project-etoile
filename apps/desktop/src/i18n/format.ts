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

/** Money shown on a screen (きまり5, docs/06 §3.3): 「$12.4M」, millions to one decimal. */
export function moneyM(m: number): string {
  return t('contracts.money', { m: (Math.round(m * 10) / 10).toFixed(1) });
}

/**
 * A player's name for a dense list row: the first name to its initial ("Beatrice Lowe" → "B. Lowe"),
 * so a phone screen keeps within its text budget (rule ⑤). The full name shows when the row opens.
 * @see docs/06 §3.3
 */
export function shortName(name: string): string {
  const i = name.indexOf(' ');
  if (i <= 1) return name;
  return `${name[0]}. ${name.slice(i + 1)}`;
}

/**
 * The family name alone, for a picture card whose face already tells who she is
 * (the full name stays in the card's label; the screen's ~200 characters, T22-06).
 * @see docs/06 §3.3
 */
export function familyName(name: string): string {
  const i = name.indexOf(' ');
  return i <= 0 ? name : name.slice(i + 1);
}
