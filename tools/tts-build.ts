/**
 * `pnpm tts-build` (T5-06, D-11): makes the audio of the built-in decks with an offline TTS at
 * build time, into `apps/desktop/public/audio/` (shipped with the app), and its manifest. Run on a
 * developer's machine; the game never calls a TTS (CLAUDE.md rule 8).
 *
 *   pnpm tts-build --piper "python3 -m piper" --model fr_FR-siwis-medium.onnx \
 *     --voice "Piper fr_FR siwis medium" --license "CC BY 4.0 (SIWIS)" [--encode afconvert|ffmpeg|none] [--limit N]
 *
 * The text goes on the TTS's standard input; it writes a WAV (`--output_file`). `--encode` makes
 * AAC .m4a (afconvert, built into macOS) or .mp3 (ffmpeg); `none` keeps the WAV. Files already
 * made are kept (the names come from the text), so only new words are spoken.
 * @see docs/02_gdd.md §10.9, docs/07_tech_architecture.md §4
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { audioFileName, speechTexts, type AudioManifest, type VocabItem } from '../packages/learning/src/index.ts';
import { arg, intArg } from './lib/cli.ts';

const root = new URL('..', import.meta.url).pathname;
const piper = arg('piper', '');
const model = arg('model', '');
const voice = arg('voice', '');
const license = arg('license', '');
const encode = arg('encode', 'afconvert');
const limit = intArg('limit', 0);
if (!piper || !model || !voice || !license) {
  console.error('usage: pnpm tts-build --piper <command> --model <voice.onnx> --voice <name> --license <licence> [--encode afconvert|ffmpeg|none]');
  process.exit(2);
}

const vocabDir = join(root, 'content/vocab');
const items: VocabItem[] = readdirSync(vocabDir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .flatMap((f) => {
    const d = JSON.parse(readFileSync(join(vocabDir, f), 'utf8')) as { id: string; items: Omit<VocabItem, 'deckId'>[] };
    return d.items.map((x) => ({ ...x, deckId: d.id }));
  });
let texts = [...new Set(items.flatMap(speechTexts))];
if (limit > 0) texts = texts.slice(0, limit);

const out = join(root, 'apps/desktop/public/audio');
mkdirSync(join(out, 'fr'), { recursive: true });
const ext = encode === 'afconvert' ? 'm4a' : encode === 'ffmpeg' ? 'mp3' : 'wav';
const [cmd, ...cmdArgs] = piper.split(/\s+/);
const files: Record<string, string> = {};
let made = 0;
for (const text of texts) {
  const name = `fr/${audioFileName(text)}.${ext}`;
  files[text] = name;
  const target = join(out, name);
  if (existsSync(target)) continue;
  const wav = join(out, 'fr', `${audioFileName(text)}.tmp.wav`);
  const r = spawnSync(cmd!, [...cmdArgs, '--model', model, '--output_file', wav], { input: text, encoding: 'utf8' });
  if (r.status !== 0 || !existsSync(wav)) throw new Error(`the TTS failed on "${text}": ${r.stderr}`);
  if (encode === 'afconvert') execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '48000', wav, target]);
  else if (encode === 'ffmpeg') execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', wav, '-b:a', '48k', target]);
  else execFileSync('cp', [wav, target]);
  rmSync(wav);
  made++;
  if (made % 100 === 0) console.log(`${made} made`);
}
const manifest: AudioManifest = { voice, license, files };
writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
console.log(`${texts.length} texts, ${made} new files → apps/desktop/public/audio/`);
