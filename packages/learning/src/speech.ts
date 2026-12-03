/**
 * What is spoken (T5-06): the texts of a deck that the questions play, and their audio file
 * names. The build-time TTS (`pnpm tts-build`) makes a file for each; the app plays the file when
 * it has one and the OS voice otherwise (docs/02 §10.9, D-11).
 * @see docs/02_gdd.md §10.9, docs/07_tech_architecture.md §4
 */
import { withArticle } from './cards.ts';
import { hashSeed } from './random.ts';
import type { VocabItem } from './types.ts';

/** The texts a word's questions play: the word alone (sound), with its article, its example. */
export function speechTexts(item: VocabItem): string[] {
  const out = [item.lemma, withArticle(item)];
  if (item.exampleFr) out.push(item.exampleFr);
  return [...new Set(out)];
}

/** The file name (no extension) of a text's audio: stable, from the text alone. */
export function audioFileName(text: string): string {
  const t = text.normalize('NFC');
  return `fr-${hashSeed(t).toString(16).padStart(8, '0')}${hashSeed(`~${t}`).toString(16).padStart(8, '0')}`;
}

/** `public/audio/manifest.json`: which texts have a file, and the voice that made them. */
export interface AudioManifest {
  readonly voice: string;
  readonly license: string;
  /** Text → file under `audio/` (e.g. `fr/fr-0a1b….m4a`). */
  readonly files: Readonly<Record<string, string>>;
}
