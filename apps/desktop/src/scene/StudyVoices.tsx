/**
 * The study voices in 「素材」 (ADR-023, docs/12 §10.4, T17-06): her → a scene → several sound
 * files (MP3, M4A, OGG, WAV; told by their bytes), kept as the imported assets are (art.db
 * `user_assets`, kind `voice`, key `<character>_<scene>`), carried by the library's zip. In the
 * study together they play in turn with her line.
 * @see docs/12_assets.md §10.4
 */
import { useEffect, useRef, useState } from 'react';
import { STAGE_VOICE_SCENES, STUDY_VOICE_SCENES, voiceKey, type UserAssetRow, type VoiceScene } from '@etoile/assets';
import { t, type MessageKey } from '../i18n/index.ts';
import { useArt } from '../art/library.ts';
import { Button, Picker } from '../ui/controls.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { AddButton, importFiles } from './AssetsScreen.tsx';

const ACCEPT = { library: 'audio/*', files: '.mp3,.m4a,.ogg,.wav,audio/mpeg,audio/mp4,audio/ogg,audio/wav' };
const sceneName = (s: VoiceScene) => t(`studyVoice.scene.${s}` as MessageKey);

/** One slot: her voices for a scene, played, taken off, added. */
function VoiceSheet({ name, slot, scene, rows, onClose, onChanged }: { name: string; slot: string; scene: VoiceScene; rows: readonly UserAssetRow[]; onClose: () => void; onChanged: () => Promise<void> }) {
  const lib = useArt();
  const [note, setNote] = useState<string | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  const sound = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => sound.current?.pause(), []);
  const mine = rows.filter((r) => r.kind === 'voice' && r.key === slot).sort((a, b) => a.number - b.number);
  const take = async (files: File[]) => {
    setNote(t('assetLib.adding'));
    const r = await importFiles(lib, 'voice', slot, files);
    await onChanged();
    setNote([t('assetLib.added', { n: r.added }), ...r.failed].join(' '));
  };
  const play = (r: UserAssetRow) => {
    sound.current?.pause();
    if (playing === r.number) return setPlaying(null);
    const a = new Audio(lib.assetUrl(r.hash, 'asset'));
    sound.current = a;
    a.onended = () => setPlaying(null);
    void a.play().catch(() => setPlaying(null));
    setPlaying(r.number);
  };
  return (
    <Sheet title={t('studyVoice.slot', { name, scene: sceneName(scene) })} onClose={onClose} className="asset-key-sheet" footer={<Button onClick={onClose}>{t('assetLib.close')}</Button>}>
      {mine.length === 0 ? (
        <p className="muted">{t('studyVoice.empty')}</p>
      ) : (
        <ul className="ds-rowcards asset-files">
          {mine.map((r) => (
            <li key={r.number} className="ds-rowcard mine">
              <span className="asset-file-label">
                {t('assetLib.mine', { n: r.number })}
                {r.seconds ? <small> {t('assetLib.seconds', { s: r.seconds.toFixed(1) })}</small> : null}
              </span>
              <Button variant="secondary" className="asset-play" onClick={() => play(r)}>
                {playing === r.number ? t('assetLib.stop') : t('assetLib.play')}
              </Button>
              <Button
                variant="secondary"
                className="asset-remove"
                onClick={() =>
                  void lib
                    .assetRemove('voice', slot, r.number)
                    .then(onChanged)
                    .then(() => setNote(t('assetLib.removed')))
                }
              >
                {t('assetLib.remove')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="asset-key-actions">
        <AddButton primary label={t('assetLib.fromLibrary')} accept={ACCEPT.library} onFiles={(f) => void take(f)} />
        <AddButton label={t('assetLib.fromFiles')} accept={ACCEPT.files} onFiles={(f) => void take(f)} />
      </div>
      {note && (
        <p className="note" role="status">
          {note}
        </p>
      )}
    </Sheet>
  );
}

/**
 * The 「キャラのボイス」 tab: her (the mains, with how many voices each has), then a row a scene —
 * the study's seven, then the home, the cut-in, the MVP and the win (T21-04).
 * @see docs/12 §10.4
 */
export function StudyVoiceTab({ characters, rows, onChanged }: { characters: readonly { readonly key: string; readonly name: string }[]; rows: readonly UserAssetRow[]; onChanged: () => Promise<void> }) {
  const [who, setWho] = useState(characters[0]?.key ?? '');
  const [open, setOpen] = useState<VoiceScene | null>(null);
  const voices = rows.filter((r) => r.kind === 'voice');
  const countOf = (key: string) => voices.filter((r) => r.key.startsWith(`${key}_`)).length;
  const her = characters.find((c) => c.key === who) ?? characters[0];
  if (!her) return null;
  return (
    <div className="study-voices">
      <Picker
        label={t('studyVoice.character')}
        value={her.key}
        options={characters.map((c) => ({ id: c.key, label: countOf(c.key) > 0 ? t('studyVoice.who', { name: c.name, n: countOf(c.key) }) : c.name }))}
        onChange={setWho}
      />
      {(
        [
          ['study', STUDY_VOICE_SCENES],
          ['stage', STAGE_VOICE_SCENES],
        ] as const
      ).map(([group, scenes]) => (
        <section key={group} className="voice-group" aria-label={t(`studyVoice.group.${group}`)}>
          <h3 className="voice-group-title">{t(`studyVoice.group.${group}`)}</h3>
          <ul className="ds-rowcards asset-rows">
            {scenes.map((scene: VoiceScene) => {
              const n = voices.filter((r) => r.key === voiceKey(her.key, scene)).length;
              return (
                <li key={scene}>
                  <button type="button" className={`ds-rowcard asset-row-button asset-row-${n > 0 ? 'mine' : 'none'}`} onClick={() => setOpen(scene)}>
                    <span className="asset-row-name">{sceneName(scene)}</span>
                    <span className="asset-row-n">{n > 0 ? t('studyVoice.count', { n }) : t('studyVoice.none')}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {open && <VoiceSheet name={her.name} slot={voiceKey(her.key, open)} scene={open} rows={rows} onClose={() => setOpen(null)} onChanged={onChanged} />}
    </div>
  );
}
