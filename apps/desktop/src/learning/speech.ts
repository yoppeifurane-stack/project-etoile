/**
 * Playing French (T5-06, D-11): the shipped audio of a text when the build made one
 * (`public/audio/manifest.json`, `pnpm tts-build`), otherwise the OS voice (Web Speech API,
 * a French voice). No network: the manifest and files are the app's own.
 * @see docs/02_gdd.md §10.9, docs/07_tech_architecture.md §4
 */
import type { AudioManifest } from '@etoile/learning';

let manifest: Promise<AudioManifest | null> | null = null;

/** The shipped audio's manifest, or null when the build has none. */
export function audioManifest(base = import.meta.env.BASE_URL ?? '/'): Promise<AudioManifest | null> {
  manifest ??= fetch(`${base}audio/manifest.json`)
    .then((r) => (r.ok ? (r.json() as Promise<AudioManifest>) : null))
    .catch(() => null);
  return manifest;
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
  return frenchVoices().length > 0 ? 'OS' : 'NONE';
}

/** Whether audio questions can be asked at all (a shipped file set, or a French OS voice). */
export async function audioAvailable(): Promise<boolean> {
  const m = await audioManifest();
  return (m !== null && Object.keys(m.files).length > 0) || frenchVoices().length > 0;
}

/**
 * Says a text: the shipped file if there is one, else the OS voice (`rate` a little slow for a
 * learner). Resolves when it has finished.
 */
export async function speak(text: string, rate = 0.9): Promise<void> {
  const m = await audioManifest();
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
