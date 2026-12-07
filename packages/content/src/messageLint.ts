/**
 * The words of the messages while studying (T15-05, docs/02 §10.12 の3): each listed word is in a
 * deck and its form is in the message or a reply; mostly A1–A2 (at least `minEasy` of the words,
 * and one in every message).
 * @see docs/02_gdd.md §10.12 の3
 */
import type { EventDef } from './schemas/events.ts';
import type { VocabDeck } from './schemas/vocab.ts';

export interface MessageWordIssue {
  readonly severity: 'error' | 'warning';
  readonly file: string;
  readonly where: string;
  readonly message: string;
}

/** The share of the messages' words that must be A1–A2. */
export const MESSAGE_MIN_EASY = 0.8;

const EASY = new Set(['A1', 'A2']);

/** Whether `form` stands as a word of `text` (case aside, accents kept). */
export function hasWord(text: string, form: string): boolean {
  const esc = form.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}])${esc}(?!\\p{L})`, 'u').test(text.toLowerCase().replaceAll('’', "'"));
}

export function checkMessageWords(events: readonly { readonly pack: string; readonly event: EventDef }[], decks: readonly (VocabDeck | undefined)[]): MessageWordIssue[] {
  const level = new Map<string, string>();
  for (const d of decks) if (d) for (const x of d.items) if (!level.has(x.lemma)) level.set(x.lemma, d.cefr);
  const out: MessageWordIssue[] = [];
  let all = 0;
  let easy = 0;
  for (const { pack, event: e } of events) {
    const m = e.message;
    if (!m) continue;
    const fail = (message: string, severity: 'error' | 'warning' = 'error') => out.push({ severity, file: `events/${pack}.json`, where: `${e.id}.message.words`, message });
    const texts = [m.textFr, ...m.replies.map((r) => r.textFr)];
    let mine = 0;
    for (const w of m.words) {
      const [lemma, form = lemma] = w.split(':') as [string, string?];
      const cefr = level.get(lemma);
      if (!cefr) fail(`${lemma} is in no deck`);
      else {
        all++;
        if (EASY.has(cefr)) {
          easy++;
          mine++;
        }
      }
      if (!texts.some((t) => hasWord(t, form))) fail(`"${form}" is not in the message or its replies`);
    }
    if (mine === 0) fail('no A1–A2 word');
  }
  if (all > 0 && easy / all < MESSAGE_MIN_EASY)
    out.push({ severity: 'error', file: 'events', where: 'message.words', message: `${Math.round((100 * easy) / all)}% of the messages' words are A1–A2 (at least ${Math.round(MESSAGE_MIN_EASY * 100)}%)` });
  return out;
}
