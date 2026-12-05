/**
 * Checks a batch of new vocabulary entries before it joins a deck (docs/02 §10.1):
 *   node tools/vocab/check-batch.ts <batch.json> [--lemmas <list.tsv>] [--decks content/vocab]
 * The batch is a JSON array of deck items (`VocabItemSchema`; any id like `b07-0001`). It must be
 * valid, Japanese where Japanese is expected, use the broad IPA of the decks, and hold no word
 * (lemma + part of speech) already in a deck. With `--lemmas` (lines `lemma<TAB>pos`), the batch
 * must hold exactly those words. Errors stop it (exit 1); warnings are printed.
 * @see docs/02_gdd.md §10.1
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { VocabItemSchema } from '../../packages/content/src/schemas/vocab.ts';

const args = process.argv.slice(2);
const file = args[0];
if (!file) throw new Error('usage: check-batch.ts <batch.json> [--lemmas list.tsv] [--decks dir]');
const opt = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const decks = opt('--decks') ?? 'content/vocab';
const lemmaFile = opt('--lemmas');

const JA = /[぀-ヿ一-鿿]/;
// The decks' broad IPA (docs/02 §10.1): these letters, the length mark, nasal tilde, spaces, links.
const IPA = /^[abdefhijklmnoprstuvwyzɑɛəøœɔʁʃʒɲŋɥɡ̃ː .‿ʔ-]+$/u;
const errors: string[] = [];
const warnings: string[] = [];

const existing = new Set<string>();
for (const f of readdirSync(decks).filter((x) => x.endsWith('.json'))) {
  const d = JSON.parse(readFileSync(join(decks, f), 'utf8')) as { items: { lemma: string; pos: string }[] };
  for (const x of d.items) existing.add(`${x.lemma}|${x.pos}`);
}

const batch = JSON.parse(readFileSync(file, 'utf8')) as unknown[];
if (!Array.isArray(batch)) throw new Error('the batch must be a JSON array');
const seen = new Set<string>();
batch.forEach((raw, i) => {
  const r = VocabItemSchema.safeParse(raw);
  const tag = `#${i} ${(raw as { lemma?: string }).lemma ?? '?'}`;
  if (!r.success) {
    for (const e of r.error.issues) errors.push(`${tag}: ${e.path.join('.')} ${e.message}`);
    return;
  }
  const x = r.data;
  const key = `${x.lemma}|${x.pos}`;
  if (seen.has(key)) errors.push(`${tag}: twice in the batch`);
  seen.add(key);
  if (existing.has(key)) errors.push(`${tag}: already in a deck (${key})`);
  // A number is glossed with digits, as in the A1 deck (13, 100万).
  if (!x.meanings.every((m) => JA.test(m) || (x.pos === 'num' && /^[0-9,.]+万?$/.test(m)))) errors.push(`${tag}: meanings must be Japanese`);
  if (!JA.test(x.exampleJa)) errors.push(`${tag}: exampleJa must be Japanese`);
  if (JA.test(x.exampleFr)) errors.push(`${tag}: exampleFr has Japanese`);
  if (x.exampleFr.length > 120) warnings.push(`${tag}: a long example (${x.exampleFr.length} letters)`);
  if (!x.ipa) errors.push(`${tag}: no IPA`);
  else if (!IPA.test(x.ipa)) errors.push(`${tag}: IPA "${x.ipa}" has letters the decks do not use`);
  if (x.pos === 'n' && !x.plural && !x.pluralOnly) warnings.push(`${tag}: a noun without a plural (uncountable?)`);
  if (x.pos === 'adj' && !x.feminine) warnings.push(`${tag}: an adjective without a feminine (same form?)`);
  if (x.meanings.length > 4) warnings.push(`${tag}: more than 4 meanings`);
});

if (lemmaFile) {
  const want = readFileSync(lemmaFile, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split('\t').slice(0, 2).join('|'));
  for (const w of want) if (!seen.has(w)) errors.push(`missing from the batch: ${w}`);
  for (const s of seen) if (!want.includes(s)) errors.push(`not in the list: ${s}`);
}

for (const w of warnings) console.log(`⚠ ${w}`);
for (const e of errors) console.log(`✗ ${e}`);
console.log(errors.length ? `✗ ${errors.length} error(s) in ${batch.length} entries` : `✓ ${batch.length} entries, ${warnings.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
