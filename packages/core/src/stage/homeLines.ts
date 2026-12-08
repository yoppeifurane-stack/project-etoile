/**
 * Her line on the home (T18-03, docs/06 §4.0): the stage from her affinity, dating and the
 * settings (the study session's `studyStage`: BOND and LOVER only at fan service 2 or more; LOVER
 * only when dating at romance 2), the cell of her personality — the romance-0 version at romance 0
 * — with her own lines first, and one line of the time by the slot (the display's own stream: the
 * same slot shows the same line).
 * @see docs/06_ui_ux.md §4.0
 */
import { hash64 } from '@etoile/engine';
import type { HomeLines, HomeTime } from '@etoile/content';
import { studyStage } from '../study/studyLines.ts';

/** Who says the line. */
export interface HomeSpeaker {
  readonly key: string;
  readonly personality: string;
  readonly level: number;
  readonly dating: boolean;
  readonly romance: number;
  readonly fanService: number;
}

/**
 * Her lines for a time of day (her own before the template's; the romance-0 version at romance 0).
 * @see docs/06 §4.0
 */
export function homeLinesFor(h: HomeLines, a: HomeSpeaker, time: HomeTime): readonly string[] {
  const stage = studyStage(a, h);
  const byP = h.personality[a.personality as keyof HomeLines['personality']] ?? h.personality.LEADER;
  const cell = byP[stage];
  const plain = a.romance === 0;
  const base = plain && cell.romance0 && cell.romance0 !== 'SAME' ? cell.romance0 : cell.lines;
  const own = h.byCharacter[a.key]?.[stage];
  const mine = plain ? own?.romance0 : own?.lines;
  return mine?.[time]?.length ? mine[time] : base[time];
}

/**
 * Her line on the home for this slot (`date` and `slot` key the display's own draw).
 * @see docs/06 §4.0
 */
export function homeLine(h: HomeLines, a: HomeSpeaker, time: HomeTime, date: string, slot: string): string | undefined {
  const ls = homeLinesFor(h, a, time);
  if (!ls.length) return undefined;
  return ls[Number(hash64('home-line', a.key, date, slot) % BigInt(ls.length))];
}
