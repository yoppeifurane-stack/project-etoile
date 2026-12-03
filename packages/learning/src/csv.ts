/**
 * A user's words from CSV (T5-07, docs/02 §10.1): columns French, Japanese, example, example's
 * translation, tags (`;`-separated). A header row is skipped when its first cell is `fr`/`french`
 * or 仏/フランス語. Quotes as in RFC 4180. A French word starting with an article (le, la, l', un,
 * une) is a noun of that gender (the article is dropped); anything else is an expression.
 * @see docs/02_gdd.md §10.1
 */
import type { VocabItem } from './types.ts';

/** Rows of a CSV text (commas, quotes with "" inside, CR/LF). */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const HEADER = /^(fr|french|français|francais|仏|フランス語)$/i;
const ARTICLE = /^(le|la|un|une)\s+(.+)$|^l['’]\s*(.+)$/i;

/** A CSV problem: the line (1-based) and what is wrong. */
export interface CsvIssue {
  readonly line: number;
  readonly problem: 'NO_FRENCH' | 'NO_JAPANESE' | 'DUPLICATE';
}

/**
 * The words of a CSV as a deck's items (ids `<deckId>-0001` …); rows without French or Japanese,
 * and repeated words, are left out and reported.
 */
export function vocabFromCsv(text: string, deckId: string): { items: Omit<VocabItem, 'deckId'>[]; issues: CsvIssue[] } {
  const rows = parseCsvRows(text);
  const items: Omit<VocabItem, 'deckId'>[] = [];
  const issues: CsvIssue[] = [];
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    const line = i + 1;
    const [fr0 = '', ja = '', ex = '', exJa = '', tags = ''] = r.map((c) => c.trim().normalize('NFC'));
    if (i === 0 && HEADER.test(fr0)) return;
    if (!fr0) return void issues.push({ line, problem: 'NO_FRENCH' });
    if (!ja) return void issues.push({ line, problem: 'NO_JAPANESE' });
    if (seen.has(fr0.toLowerCase())) return void issues.push({ line, problem: 'DUPLICATE' });
    seen.add(fr0.toLowerCase());
    const m = ARTICLE.exec(fr0);
    const article = m ? (m[1] ?? 'l').toLowerCase() : null;
    const lemma = m ? (m[2] ?? m[3] ?? fr0) : fr0;
    // l' tells no gender: a noun without the le/la question.
    const gender = article === 'le' || article === 'un' ? 'm' : article === 'la' || article === 'une' ? 'f' : null;
    const form = ex && ex.split(lemma).length === 2 ? lemma : null;
    items.push({
      id: `${deckId}-${String(items.length + 1).padStart(4, '0')}`,
      lemma,
      pos: m ? 'n' : 'expr',
      gender,
      meanings: ja.split(/[、;；]/).map((x) => x.trim()).filter(Boolean),
      exampleFr: ex || null,
      exampleJa: exJa || null,
      exampleForm: form,
      cefr: null,
      freqRank: items.length + 1,
      ...(tags ? { tags: tags.split(/[;；]/).map((x) => x.trim()).filter(Boolean) } : {}),
    });
  });
  return { items, issues };
}
