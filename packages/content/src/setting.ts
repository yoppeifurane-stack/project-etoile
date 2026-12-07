/**
 * The old setting check (T14-09, ADR-020): after the move to Paris, no Las Vegas word is left in
 * the text of the events, the places and the prompts. Bree's origin, her signature ability and the
 * league's history are allowed (she grew up in Las Vegas; the old club is history). Codes and ids
 * are not text (a save from before the move still has the LVE club and its DESERT climate).
 * Pure: works on the raw files, so it runs even when a schema fails.
 * @see docs/instructions/phase14.md (T14-09)
 * @see docs/02_gdd.md §11.14
 */
import type { RefIssue } from './refs.ts';

/** The words of the old setting. Latin words match whole words, any case. */
export const OLD_SETTING_WORDS = ['ラスベガス', 'ベガス', '砂漠', 'ストリップ', 'カジノ', 'Las Vegas', 'Vegas', 'desert', 'casino'] as const;

/** Folders and files the check reads (events, places, prompts, characters). */
const SCANNED = /^(events|characters|scenes|collab|assets)\/|^(dates|memorial_prompts|costumes|expansion|partner_lines|tutorial)\.json$/;

/** Allowed mentions: Bree's origin (T14-05 kept them on purpose), and the whole of her character file. */
export const OLD_SETTING_ALLOWED = {
  files: ['characters/bree.json'],
  events: ['bree_daily_10', 'bree_date_03', 'bree_date_07', 'bree_date_08', 'bree_story_02', 'group_mains_08'],
} as const;

const latin = new RegExp(`\\b(${OLD_SETTING_WORDS.filter((w) => /^[A-Za-z ]+$/.test(w)).join('|')})\\b`, 'i');
const kana = OLD_SETTING_WORDS.filter((w) => !/^[A-Za-z ]+$/.test(w));

/** The first old-setting word in a text, if any. */
export function oldSettingWord(text: string): string | undefined {
  return kana.find((w) => text.includes(w)) ?? latin.exec(text)?.[1];
}

/**
 * Every old-setting word in the scanned files' text, as errors (ids and keys are not text).
 * @see docs/instructions/phase14.md (T14-09)
 */
export function findOldSetting(files: readonly { readonly path: string; readonly text: string }[], allowed: { readonly files: readonly string[]; readonly events: readonly string[] } = OLD_SETTING_ALLOWED): RefIssue[] {
  const out: RefIssue[] = [];
  for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    if (!SCANNED.test(f.path) || allowed.files.includes(f.path)) continue;
    let json: unknown;
    try {
      json = JSON.parse(f.text);
    } catch {
      continue; // the syntax error is reported elsewhere
    }
    const walk = (v: unknown, where: string, event: string | undefined): void => {
      if (typeof v === 'string') {
        if (/^[A-Z0-9_]+$/.test(v)) return; // a code (e.g. the old club's climate in an old save), not text
        const w = oldSettingWord(v);
        if (w && !(event && allowed.events.includes(event))) {
          out.push({ severity: 'error', file: f.path, where, message: `the old setting ("${w}") after the move to Paris (T14-09; allowed only for Bree's origin)` });
        }
      } else if (Array.isArray(v)) {
        v.forEach((x, i) => walk(x, `${where}[${i}]`, event));
      } else if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        const ev = f.path.startsWith('events/') && typeof o['id'] === 'string' && 'kind' in o ? (o['id'] as string) : event;
        for (const k of Object.keys(o).sort()) {
          if (k === 'id') continue;
          walk(o[k], where ? `${where}.${k}` : k, ev);
        }
      }
    };
    walk(json, '', undefined);
  }
  return out;
}
