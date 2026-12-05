/**
 * Playing French (T5-06, D-11): the shipped audio of a text when the build made one
 * (`public/audio/manifest.json`, `pnpm tts-build`), otherwise the OS voice (Web Speech API,
 * a French voice). No network: the manifest and files are the app's own.
 *
 * The iPhone (T8-03): its voices come a moment after start (`voiceschanged`), the first `speak`
 * must happen inside a tap (`primeSpeech` on the first gesture), and a tap's permission is lost
 * across an `await`, so once the manifest is known `speak` starts at once.
 * @see docs/02_gdd.md §10.9, docs/07_tech_architecture.md §4, docs/adr/ADR-012-ios.md
 */
import type { AudioManifest } from '@etoile/learning';

let manifest: Promise<AudioManifest | null> | null = null;
/** The manifest once read (undefined until then): `speak` then needs no `await`. */
let known: AudioManifest | null | undefined;

/** The shipped audio's manifest, or null when the build has none. */
export function audioManifest(base = import.meta.env.BASE_URL ?? '/'): Promise<AudioManifest | null> {
  manifest ??= fetch(`${base}audio/manifest.json`)
    .then((r) => (r.ok ? (r.json() as Promise<AudioManifest>) : null))
    .catch(() => null)
    .then((m) => (known = m));
  return manifest;
}

type Synth = Pick<SpeechSynthesis, 'getVoices'> & Partial<Pick<SpeechSynthesis, 'addEventListener' | 'removeEventListener'>>;

/**
 * The OS voices, waiting a little when the list is still empty (WebKit fills it after start and
 * says so with `voiceschanged`).
 */
export function voicesReady(synth: Synth | undefined = globalThis.speechSynthesis, waitMs = 1500): Promise<SpeechSynthesisVoice[]> {
  if (!synth) return Promise.resolve([]);
  const now = synth.getVoices();
  if (now.length > 0 || !synth.addEventListener) return Promise.resolve(now);
  return new Promise((done) => {
    const finish = () => {
      clearTimeout(timer);
      synth.removeEventListener?.('voiceschanged', finish);
      done(synth.getVoices());
    };
    const timer = setTimeout(finish, waitMs);
    synth.addEventListener!('voiceschanged', finish);
  });
}

/**
 * Inside the first tap or key (T8-03): an empty, silent utterance, after which WebKit lets the
 * page speak without a gesture; also starts reading the manifest and the voices.
 */
export function primeSpeech(synth: SpeechSynthesis | undefined = globalThis.speechSynthesis): void {
  void audioManifest();
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return;
  void voicesReady(synth);
  try {
    const u = new SpeechSynthesisUtterance('');
    u.volume = 0;
    synth.speak(u);
  } catch {
    // No voice at all: the learning screen then asks no audio questions.
  }
}

/** The OS voices for French, France first (fr-FR, then fr-CA, fr-BE, fr-CH …). */
export function frenchVoices(synth: Pick<SpeechSynthesis, 'getVoices'> | undefined = globalThis.speechSynthesis): SpeechSynthesisVoice[] {
  if (!synth) return [];
  const fr = synth.getVoices().filter((v) => v.lang.toLowerCase().replace('_', '-').startsWith('fr'));
  return fr.sort((a, b) => Number(b.lang.replace('_', '-') === 'fr-FR') - Number(a.lang.replace('_', '-') === 'fr-FR') || Number(b.localService) - Number(a.localService));
}

/** Where a text's sound comes from: a shipped file, the OS voice, or nothing (no audio questions). */
export async function speechSource(text: string): Promise<'FILE' | 'OS' | 'NONE'> {
  const m = await audioManifest();
  if (m?.files[text]) return 'FILE';
  await voicesReady();
  return frenchVoices().length > 0 ? 'OS' : 'NONE';
}

/** Whether audio questions can be asked at all (a shipped file set, or a French OS voice). */
export async function audioAvailable(): Promise<boolean> {
  const m = await audioManifest();
  if (m !== null && Object.keys(m.files).length > 0) return true;
  await voicesReady();
  return frenchVoices().length > 0;
}

/**
 * Says a text: the shipped file if there is one, else the OS voice (`rate` a little slow for a
 * learner). Resolves when it has finished. Once the manifest is known it starts without an
 * `await`, inside the tap that asked for it (T8-03).
 */
export async function speak(text: string, rate = 0.9): Promise<void> {
  const m = known !== undefined ? known : await audioManifest();
  const file = m?.files[text];
  if (file) {
    const audio = new Audio(`${import.meta.env.BASE_URL ?? '/'}audio/${file}`);
    await new Promise<void>((done, fail) => {
      audio.onended = () => done();
      audio.onerror = () => fail(new Error(`cannot play ${file}`));
      void audio.play().catch(fail);
    });
    return;
  }
  const synth = globalThis.speechSynthesis;
  const [voice] = frenchVoices(synth);
  if (!synth || !voice) throw new Error('no French voice');
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = rate;
  await new Promise<void>((done) => {
    u.onend = () => done();
    u.onerror = () => done();
    synth.speak(u);
  });
}
