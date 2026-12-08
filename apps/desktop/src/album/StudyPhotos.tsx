/**
 * Study photos in the album (ADR-023, docs/11 §13, T17-02): the 「勉強会の写真」 tab — by character
 * and by tier, the count, NEW on the ones not seen, the full-screen viewer, taking one off — and
 * adding photos without file names (the character, then the tier, then several photos; on iPhone
 * from Photos). Tiers above the save's fan-service setting are neither shown nor counted. The
 * photos live in art.db and `art/study/` (every save); the game never calls an image AI (rule 8).
 * @see docs/11_art_pipeline.md §13, docs/02_gdd.md §10.13
 */
import { useCallback, useEffect, useState } from 'react';
import type { SceneCatalog } from '../ipc/protocol.ts';
import { useArt, type StudyPhoto } from '../art/library.ts';
import { unlockOf, useUnlock } from '../ui/unlock.tsx';
import { ImageViewer, type ViewerItem } from '../art/ImageViewer.tsx';
import { readBytes } from '../players/VisualTab.tsx';
import { t } from '../i18n/index.ts';
import { Button, Picker } from '../ui/controls.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { AddButton } from './ScenePhotos.tsx';

type StudyTierN = 1 | 2 | 3 | 4;
/** A tier's name in the album (段階1 私服 …). */
export const tierName = (x: number): string => t(`studyPhoto.tierName.${Math.min(4, Math.max(1, x)) as StudyTierN}`);
const tierHelp = (x: number): string => t(`studyPhoto.tierHelp.${Math.min(4, Math.max(1, x)) as StudyTierN}`);

/** The tiers the setting shows (1..cap; 4 only at 3). */
export function studyTiersShown(cap: number): number[] {
  return [1, 2, 3, 4].filter((x) => x <= cap);
}

/** Takes in photos for one character and tier (numbered on from the last); how many came in. */
async function addStudyPhotos(lib: ReturnType<typeof useArt>, files: readonly File[], key: string, tier: number): Promise<{ added: number; failed: string[]; urls: string[] }> {
  let added = 0;
  const failed: string[] = [];
  const urls: string[] = [];
  for (const f of files) {
    try {
      const photo = await lib.studyImport(await readBytes(f), key, tier, undefined, new Date().toISOString());
      urls.push(lib.studyUrl(photo.hash));
      added++;
    } catch (e) {
      failed.push(`${f.name}: ${String(e)}`);
    }
  }
  return { added, failed, urls };
}

/** The album's 「勉強会の写真」 tab (docs/11 §13). */
export function AlbumStudy({ catalog }: { catalog: SceneCatalog }) {
  const lib = useArt();
  const cap = catalog.studyCap ?? 0;
  const tiers = studyTiersShown(cap);
  const [photos, setPhotos] = useState<readonly StudyPhoto[] | null>(null);
  const [who, setWho] = useState('');
  const [tier, setTier] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(() => void lib.studyPhotos().then(setPhotos).catch(() => setPhotos([])), [lib]);
  useEffect(load, [load]);
  if (!photos) return null;
  const names = new Map(catalog.characters.map((c) => [c.key, c.name]));
  // Only the mains, and the tiers the save's setting shows.
  const allowed = photos.filter((p) => names.has(p.contentKey) && p.tier <= cap);
  const shown = allowed.filter((p) => (who === '' || p.contentKey === who) && (tier === '' || String(p.tier) === tier));
  const label = (p: StudyPhoto) => t('studyPhoto.label', { name: names.get(p.contentKey) ?? p.contentKey, tier: p.tier, n: p.number });
  const items: ViewerItem[] = shown.map((p) => ({ hash: p.hash, url: lib.studyUrl(p.hash), label: label(p) }));
  const view = async (i: number) => {
    setOpen(i);
    const p = shown[i];
    if (p && !p.seen) {
      await lib.studySeen(p.contentKey, p.tier, p.hash, false).catch(() => {});
      load();
    }
  };
  const remove = async (p: StudyPhoto) => {
    setRemoving(null);
    await lib.studyRemove(p.contentKey, p.tier, p.number).catch(() => {});
    setNote(t('studyPhoto.removed', { label: label(p) }));
    load();
  };
  const fresh = shown.filter((p) => !p.seen).length;
  const idOf = (p: StudyPhoto) => `${p.contentKey}-${p.tier}-${p.number}`;
  return (
    <>
      {open !== null && <ImageViewer items={items} start={open} onClose={() => setOpen(null)} />}
      {cap === 0 ? (
        <p className="muted">{t('studyPhoto.closed')}</p>
      ) : (
        <>
          <div className="album-head scene-album-head">
            <Picker
              label={t('album.who')}
              className="album-who"
              value={who}
              options={[{ id: '', label: t('album.everyone') }, ...catalog.characters.map((c) => ({ id: c.key, label: t('album.whoOption', { name: c.name, n: allowed.filter((p) => p.contentKey === c.key).length }) }))]}
              onChange={setWho}
            />
            <Picker
              label={t('studyPhoto.tier')}
              className="album-where"
              value={tier}
              options={[
                { id: '', label: t('studyPhoto.allTiers') },
                ...tiers.map((x) => ({ id: String(x), label: t('studyPhoto.tierOption', { tier: tierName(x), n: allowed.filter((p) => p.tier === x && (who === '' || p.contentKey === who)).length }) })),
              ]}
              onChange={setTier}
            />
            <p className="album-count">
              {t('studyPhoto.count')} <b className="big-num">{shown.length}</b>
              {fresh > 0 && <span className="scene-new-count">{t('scenePhoto.newCount', { n: fresh })}</span>}
            </p>
          </div>
          <div className="scene-album-actions">
            <Button variant="secondary" onClick={() => setAdding(true)}>
              {t('studyPhoto.add')}
            </Button>
          </div>
          {note && (
            <p className="note" role="status">
              {note}
            </p>
          )}
          {shown.length === 0 ? (
            <p className="muted">{t('studyPhoto.empty')}</p>
          ) : (
            <ul className="album-grid scene-album study-album">
              {shown.map((p, i) => (
                <li key={idOf(p)}>
                  <button type="button" onClick={() => void view(i)} aria-label={t('scenePhoto.open', { label: label(p) })}>
                    <img src={lib.studyUrl(p.hash)} alt="" width={120} height={160} draggable={false} />
                    {!p.seen && <b className="scene-new">NEW</b>}
                    <span>{names.get(p.contentKey)}</span>
                    <span className="muted">
                      {tierName(p.tier)} {String(p.number).padStart(2, '0')}
                    </span>
                  </button>
                  {removing === idOf(p) ? (
                    <Button variant="secondary" className="study-remove sure" onClick={() => void remove(p)}>
                      {t('studyPhoto.removeSure')}
                    </Button>
                  ) : (
                    <Button variant="plain" className="study-remove" onClick={() => setRemoving(idOf(p))} aria-label={t('studyPhoto.removeOf', { label: label(p) })}>
                      {t('studyPhoto.remove')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {adding && cap > 0 && (
        <StudyAddSheet
          catalog={catalog}
          tiers={tiers}
          initial={{ key: who || catalog.characters[0]?.key || '', tier: Number(tier) || 1 }}
          onClose={() => setAdding(false)}
          onAdded={(n) => {
            setNote(t('scenePhoto.added', { n }));
            load();
          }}
        />
      )}
    </>
  );
}

/** Adding photos without file names (docs/11 §13): the character and the tier first, then the photos. */
function StudyAddSheet({
  catalog,
  tiers,
  initial,
  onClose,
  onAdded,
}: {
  catalog: SceneCatalog;
  tiers: readonly number[];
  initial: { key: string; tier: number };
  onClose: () => void;
  onAdded: (n: number) => void;
}) {
  const lib = useArt();
  const unlock = useUnlock();
  const [key, setKey] = useState(initial.key);
  const [tier, setTier] = useState(String(initial.tier));
  const [note, setNote] = useState<string | null>(null);
  const take = async (files: File[]) => {
    const r = await addStudyPhotos(lib, files, key, Number(tier));
    setNote([t('scenePhoto.added', { n: r.added }), ...r.failed].join(' '));
    unlock(unlockOf(r.urls));
    if (r.added > 0) onAdded(r.added);
  };
  return (
    <Sheet title={t('studyPhoto.add')} onClose={onClose} className="scene-photo-sheet" footer={<Button onClick={onClose}>{t('scenePhoto.close')}</Button>}>
      <Picker label={t('album.who')} value={key} options={catalog.characters.map((c) => ({ id: c.key, label: c.name }))} onChange={setKey} />
      <Picker label={t('studyPhoto.tier')} value={tier} options={tiers.map((x) => ({ id: String(x), label: tierName(x) }))} onChange={setTier} />
      <p className="muted">{tierHelp(Number(tier))}</p>
      <p className="muted">{t('studyPhoto.addHelp')}</p>
      <div className="scene-photo-actions">
        <AddButton primary label={t('scenePhoto.import')} onFiles={(f) => void take(f)} />
      </div>
      {note && (
        <p className="note" role="status">
          {note}
        </p>
      )}
    </Sheet>
  );
}
