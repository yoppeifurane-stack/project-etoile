/**
 * The staff on the characters screen (T9-08, docs/06 §4.14, docs/11 §4.6): the assistant GM's
 * profile, her imported pictures (the base one and the expressions and outfits, as the main
 * characters'), the bulk add with the file-name rule, and her FACE SHEET. Her pictures are kept in
 * the art library (shared by every save, carried in the pictures' zip); the FACE SHEET in the save.
 * The facts are a panel and the buttons the shared ones (T12-16, docs/06 §3.2). Her face frames (the
 * icon and the card) are edited on her base picture with the players' crop editor; the editor opens
 * after a new base picture is added.
 * @see docs/11_art_pipeline.md §4.6, docs/06_ui_ux.md §3.2
 */
import { useEffect, useState } from 'react';
import { DEFAULT_FOCAL, initialCrops, parseArtFilename, targetKey, variantAllowed, type ArtTarget, type Crop } from '@etoile/core';
import type { VisualSlotInput } from '@etoile/persistence';
import { ASSISTANT_KEY, type ClubRef } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { useArt, type ArtAsset, type ArtLibrary } from '../art/library.ts';
import { CropEditor, type CropDraft } from '../art/CropEditor.tsx';
import { mainSlots } from '../art/slots.ts';
import { ArtImage } from '../art/ArtImage.tsx';
import { ImageViewer } from '../art/ImageViewer.tsx';
import { BulkAdd, targetText } from '../players/BulkAdd.tsx';
import { prepareSlots } from '../art/slots.ts';
import { TUTORIAL } from '../help/glossary.ts';
import { AssistantPortrait } from '../help/AssistantGuide.tsx';
import { reloadAssistantArt, useAssistantPresets } from '../help/assistantArt.ts';
import { Button } from '../ui/controls.tsx';

const a = TUTORIAL.assistant;

/** The names her files may start with: `helene_main_smile.png`, `boyer_…`, `assistant_…`. */
const NAMES = new Set(['helene', 'boyer', 'heleneboyer', 'assistant', 'assistantgm']);

/** Where a file of hers goes by its name, or undefined (another name, or no slot word). */
export function staffTarget(file: string): ArtTarget | undefined {
  const p = parseArtFilename(file);
  if (!p || !('name' in p.key) || !NAMES.has(p.key.name)) return undefined;
  const variant = p.slot === 'STAND' && p.variant === 'NORMAL' ? '' : p.variant;
  return variantAllowed(p.slot, variant) ? { slot: p.slot, variant } : undefined;
}

/**
 * A prompt for her picture, to copy to an image tool of the user's choice (nothing is sent from the
 * game): her looks from the generated portrait's settings, then the FACE SHEET when written.
 */
export function staffPrompt(faceSheet: string): string {
  const look = a.portrait.appearance;
  // The portrait generator ties a bob to MEDIUM (LENGTH_OF); hers is a short bob (T7-27).
  const length = look.hairStyle === 'BOB' ? 'SHORT' : look.hairLength;
  const hair = `${length} ${look.hairColor} ${look.hairStyle} hair`.toLowerCase().replace(/_/g, ' ');
  const parts = [
    `portrait of an adult woman aged ${a.age}, assistant general manager of a women's American football team`,
    `${hair}, ${look.eyeColor.toLowerCase()} eyes, ${look.build.toLowerCase()} build`,
    ...(look.features.includes('GLASSES') ? ['glasses'] : []),
    ...(look.features.includes('EARRINGS') ? ['small gold star stud earrings'] : []),
    'a boldly styled, sexy office look in royal purple, white and gold, a slim gold pen, a tablet, composed and warm expression',
    ...(faceSheet.trim() ? [faceSheet.trim()] : []),
    'upper body, 3:4, clean background',
  ];
  return parts.join(', ');
}

/** Saves the slot rows as her pictures; the crops are made as for a player's. */
export async function saveStaffSlots(lib: ArtLibrary, slots: readonly VisualSlotInput[], now: string): Promise<void> {
  for (const s of slots)
    await lib.setPreset(ASSISTANT_KEY, {
      slot: s.slot,
      variant: s.variant ?? '',
      hash: s.hash,
      cropJson: s.crop ? JSON.stringify(s.crop satisfies Crop) : null,
      updatedAt: now,
    });
  await prepareSlots(lib, slots);
  await reloadAssistantArt(lib);
}

/** A preset's crop, or null (none, or not readable). */
function cropOf(json: string | null | undefined): Crop | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as Crop;
  } catch {
    return null;
  }
}

/** The frames to start editing from: her saved icon and card on this picture, else the defaults. */
export async function staffFrames(lib: ArtLibrary, hash: string): Promise<{ asset: ArtAsset; value: CropDraft }> {
  const asset = await lib.get(hash);
  if (!asset) throw new Error(t('visual.missing'));
  const init = initialCrops(asset.width, asset.height);
  const presets = await lib.presets(ASSISTANT_KEY);
  const own = (slot: 'ICON' | 'CARD') => cropOf(presets.find((p) => p.slot === slot && p.variant === '' && p.hash === hash)?.cropJson) ?? init[slot];
  return { asset, value: { focal: DEFAULT_FOCAL, ICON: own('ICON'), CARD: own('CARD') } };
}

/** Saves her icon and card cut from the base picture (the base picture itself is kept). */
export function saveStaffFrames(lib: ArtLibrary, asset: ArtAsset, value: CropDraft, now: string): Promise<void> {
  const slots = mainSlots(asset.hash, value.focal, value.ICON, value.CARD).filter((s) => s.slot !== 'MAIN');
  return saveStaffSlots(lib, slots, now);
}

/** Her card on the characters screen. @see docs/06 §4.14 */
export function StaffCard({ club, onOpen }: { club: Pick<ClubRef, 'colors'>; onOpen: () => void }) {
  return (
    <ul className="character-grid">
      <li>
        <button type="button" className="character-card" onClick={onOpen}>
          <AssistantPortrait club={club} size={110} />
          <span className="character-name">{a.nicknameJa}</span>
          <span className="muted">{a.roleJa}</span>
        </button>
      </li>
    </ul>
  );
}

/** Her profile: the facts, her pictures, the bulk add and the FACE SHEET. @see docs/11 §4.6 */
export function StaffProfile({
  club,
  faceSheet,
  onBack,
  onFaceSheet,
  now = () => new Date().toISOString(),
}: {
  club: ClubRef;
  faceSheet: string;
  onBack: () => void;
  onFaceSheet?: (id: string, text: string) => void;
  now?: () => string;
}) {
  const lib = useArt();
  const presets = useAssistantPresets();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState(faceSheet);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [frames, setFrames] = useState<{ asset: ArtAsset; value: CropDraft } | null>(null);
  useEffect(() => setText(faceSheet), [faceSheet]);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  // The pictures she was given (the icon and card cut from the base one are not listed).
  const shown = presets.filter((p) => !((p.slot === 'ICON' || p.slot === 'CARD') && p.variant === ''));
  const editFrames = (hash: string) => run(async () => setFrames(await staffFrames(lib, hash)));
  const remove = (slot: (typeof presets)[number]['slot'], variant: string) =>
    run(async () => {
      if (slot === 'MAIN' && variant === '') {
        // The base picture takes its icon and card with it.
        for (const s of ['MAIN', 'ICON', 'CARD'] as const) await lib.deletePreset(ASSISTANT_KEY, s, '');
        setFrames(null);
      } else await lib.deletePreset(ASSISTANT_KEY, slot, variant);
      await reloadAssistantArt(lib);
    });
  return (
    <section className="character-profile staff-profile" aria-label={t('chars.profile', { name: a.nicknameJa })}>
      <Button className="mg-back" onClick={onBack}>
        {t('chars.back')}
      </Button>
      <div className="character-profile-top">
        <AssistantPortrait club={club} size={160} />
        <div>
          <h2>
            {a.nameJa}（{a.nicknameJa}）
          </h2>
          <dl className="mg-figs ds-panel character-facts-dl">
            <div>
              <dt>{t('chars.staff.role')}</dt>
              <dd>{a.roleJa}</dd>
            </div>
            <div>
              <dt>{t('chars.age')}</dt>
              <dd>{t('chars.ageValue', { n: a.age })}</dd>
            </div>
          </dl>
          <p>{a.profileJa}</p>
        </div>
      </div>
      <h3>{t('chars.staff.pictures', { n: shown.length })}</h3>
      <p className="help">{t('chars.staff.picturesHelp')}</p>
      {viewing !== null && (
        <ImageViewer items={shown.map((p) => ({ hash: p.hash, label: targetText({ slot: p.slot, variant: p.variant }) }))} start={viewing} onClose={() => setViewing(null)} />
      )}
      {shown.length === 0 ? (
        <p className="muted">{t('chars.staff.noPictures')}</p>
      ) : (
        <ul className="album-grid staff-pictures">
          {shown.map((p) => {
            const name = targetText({ slot: p.slot, variant: p.variant });
            return (
              <li key={targetKey(p)}>
                <button type="button" className="staff-picture" aria-label={t('visual.imageOpen', { name })} onClick={() => setViewing(shown.indexOf(p))}>
                  <ArtImage hash={p.hash} crop={null} width={96} height={128} label="" />
                </button>
                <span className="muted">{name}</span>
                {p.slot === 'MAIN' && p.variant === '' && (
                  <Button variant="secondary" disabled={busy} aria-label={t('chars.staff.framesOf', { name })} onClick={() => void editFrames(p.hash)}>
                    {t('chars.staff.frames')}
                  </Button>
                )}
                <Button disabled={busy} aria-label={t('chars.staff.removeOf', { name })} onClick={() => void remove(p.slot, p.variant)}>
                  {t('chars.staff.remove')}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {frames && (
        <section className="card" aria-label={t('chars.staff.frames')}>
          <h3>{t('chars.staff.frames')}</h3>
          <p className="help">{t('chars.staff.framesHelp')}</p>
          <div className="crop-layout">
            <CropEditor asset={frames.asset} value={frames.value} onChange={(value) => setFrames({ ...frames, value })} />
            <div className="crop-previews" aria-label={t('visual.preview')}>
              <h4>{t('visual.preview')}</h4>
              <p className="help">{t('chars.staff.previewFace')}</p>
              <div className="preview-row">
                <ArtImage hash={frames.asset.hash} crop={frames.value.ICON} width={64} height={64} round live label="" />
                <ArtImage hash={frames.asset.hash} crop={frames.value.ICON} width={32} height={32} round live label="" />
              </div>
              <p className="help">{t('chars.staff.previewCard')}</p>
              <ArtImage hash={frames.asset.hash} crop={frames.value.CARD} width={96} height={128} live label="" />
            </div>
          </div>
          <div className="toolbar">
            <Button
              variant="primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await saveStaffFrames(lib, frames.asset, frames.value, now());
                  setFrames(null);
                })
              }
            >
              {t('visual.save')}
            </Button>
            <Button disabled={busy} onClick={() => setFrames(null)}>
              {t('visual.cancel')}
            </Button>
          </div>
        </section>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <BulkAdd busy={busy} now={now} run={run} byName={staffTarget} help={t('chars.staff.bulkHelp')} onSave={async (slots) => {
          await saveStaffSlots(lib, slots, now());
          // A new base picture: its face frames next, from the picture.
          const base = slots.find((s) => s.slot === 'MAIN' && !s.variant);
          if (base) setFrames(await staffFrames(lib, base.hash));
        }}
      />
      {onFaceSheet && (
        <>
          <h3>{t('chars.faceSheet')}</h3>
          <p className="help">{t('chars.staff.faceSheetHelp')}</p>
          <textarea aria-label={t('chars.faceSheet')} rows={4} value={text} lang="en" onChange={(e) => setText(e.target.value)} />
          <div className="toolbar">
            <Button variant="primary" disabled={text.trim() === faceSheet} onClick={() => onFaceSheet(ASSISTANT_KEY, text)}>
              {t('chars.faceSheet.save')}
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                void navigator.clipboard?.writeText(staffPrompt(text)).then(
                  () => setCopied(true),
                  () => setCopied(false),
                )
              }
            >
              {t('chars.staff.copyPrompt')}
            </Button>
            {copied !== null && <span role="status">{copied ? t('chars.staff.copied') : t('chars.staff.copyFailed')}</span>}
          </div>
        </>
      )}
    </section>
  );
}
