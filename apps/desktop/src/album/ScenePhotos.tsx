/**
 * Scene photos (ADR-018, docs/11 §12, docs/06 §4.19, T13-03): the photo a visit to an intimate spot
 * shows (one not seen yet, by the visit's hash), adding photos for a character and a place without
 * file names (numbered on from the last; on iPhone from Photos), and the album's tab — by character
 * and by place, with the count and NEW on the ones not seen — opening in the full-screen viewer.
 * The photos live in art.db and `art/scenes/` (every save); a place above the save's fan-service
 * setting is not shown. The prompt to make one (T13-04) is built by the worker and copied; the
 * game never calls an image AI (rule 8).
 * @see docs/11_art_pipeline.md §12, docs/06_ui_ux.md §4.19
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { pickScenePhoto } from '@etoile/core';
import type { SceneCatalog, SceneCharacterView, VenueSceneView } from '../ipc/protocol.ts';
import { useArt, type ScenePhoto } from '../art/library.ts';
import { ImageViewer, type ViewerItem } from '../art/ImageViewer.tsx';
import { readBytes } from '../players/VisualTab.tsx';
import { copyText } from '../art/PromptHelper.tsx';
import { isMobile } from '../platform.ts';
import { t } from '../i18n/index.ts';
import { Button, Picker } from '../ui/controls.tsx';
import { Sheet } from '../ui/Sheet.tsx';

const ACCEPT = 'image/png,image/jpeg,image/webp';

/** The mains as the desktop's bulk add reads scene photos' file names by (null outside a game). */
export const SceneCharactersContext = createContext<readonly SceneCharacterView[] | null>(null);

/** The worker's prompt of a scene photo for a main and a place (T13-04; null outside a game). */
export type ScenePromptApi = (character: string, venue: string, seed: string) => Promise<string>;
export const ScenePromptContext = createContext<ScenePromptApi | null>(null);

/**
 * The reference pictures of a scene photo (docs/11 §12): her base picture and, when there is one,
 * her first realistic photo (the lowest number at a swimwear place).
 */
async function referenceFiles(lib: ReturnType<typeof useArt>, key: string): Promise<{ name: string; hash: string }[]> {
  const base = (await lib.presets(key)).find((p) => p.slot === 'MAIN' && p.variant === '');
  const first = (await lib.scenes())
    .filter((p) => p.contentKey === key && (p.venue === 'sauna' || p.venue === 'pool' || p.venue === 'jacuzzi' || p.venue === 'nightpool'))
    .sort((a, b) => a.number - b.number || (a.venue < b.venue ? -1 : 1))[0];
  return [...(first ? [{ name: `1_${key}_photo`, hash: first.hash }] : []), ...(base ? [{ name: `2_${key}_base`, hash: base.hash }] : [])];
}

/**
 * Making a photo (docs/11 §12, T13-04): writing out her reference pictures, copying the English
 * prompt, and the prompt in full with other gestures on request.
 */
function PromptTools({ character, venue, seed }: { character: SceneCharacterView; venue: string; seed: string }) {
  const lib = useArt();
  const api = useContext(ScenePromptContext);
  const [round, setRound] = useState(0);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!api) return;
    let live = true;
    void api(character.key, venue, `${seed}|${round}`)
      .then((p) => live && setPrompt(p))
      .catch(() => live && setPrompt(null));
    return () => {
      live = false;
    };
  }, [api, character.key, venue, seed, round]);
  if (!api) return null;
  const copy = async () => setNote((await copyText(prompt ?? '')) ? t('scenePhoto.copied') : t('scenePhoto.copyFailed'));
  const exportRefs = async () => {
    try {
      const files = await referenceFiles(lib, character.key);
      if (files.length === 0) {
        setNote(t('scenePhoto.noRefs'));
        return;
      }
      const dir = await lib.exportSceneRefs(character.key, files);
      setNote(dir === null ? t('scenePhoto.noExport') : isMobile() ? t('scenePhoto.exportedPhone', { key: character.key }) : t('scenePhoto.exported', { dir }));
    } catch (e) {
      setNote(t('scenePhoto.failed', { error: String(e) }));
    }
  };
  return (
    <>
      <p className="muted">{t('scenePhoto.promptHelp')}</p>
      <div className="scene-photo-actions">
        <Button variant="secondary" onClick={() => void exportRefs()}>
          {t('scenePhoto.exportRefs')}
        </Button>
        <Button variant="primary" disabled={!prompt} onClick={() => void copy()}>
          {t('scenePhoto.copy')}
        </Button>
        <Button variant="secondary" disabled={!prompt} onClick={() => setShow(true)}>
          {t('scenePhoto.showPrompt')}
        </Button>
      </div>
      {note && (
        <p className="note" role="status">
          {note}
        </p>
      )}
      {show && prompt && (
        <Sheet
          title={t('scenePhoto.showPrompt')}
          onClose={() => setShow(false)}
          className="scene-prompt"
          footer={
            <div className="scene-photo-actions">
              <Button variant="secondary" onClick={() => setRound((n) => n + 1)}>
                {t('scenePhoto.reshuffle')}
              </Button>
              <Button variant="primary" onClick={() => void copy()}>
                {t('scenePhoto.copy')}
              </Button>
            </div>
          }
        >
          <p className="scene-prompt-text">{prompt}</p>
        </Sheet>
      )}
    </>
  );
}

/**
 * The photo of the waiting scene: the one recorded for the visit, or one picked now (marked seen
 * and recorded). `undefined` while looking, null when she has no photo there.
 * @see docs/11 §12
 */
export function useVenuePhoto(scene: VenueSceneView | undefined, onRecord?: (hash: string) => void): { photo: string | null | undefined; reload: () => void } {
  const lib = useArt();
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  const [round, setRound] = useState(0);
  const key = scene?.character?.key;
  const venue = scene?.venue;
  const visit = scene?.visit;
  const recorded = scene?.photo;
  const last = scene?.lastPhoto;
  useEffect(() => {
    if (!visit || !key || !venue) {
      setPhoto(visit ? null : undefined);
      return;
    }
    if (recorded) {
      setPhoto(recorded);
      return;
    }
    let live = true;
    void (async () => {
      try {
        const mine = (await lib.scenes()).filter((p) => p.contentKey === key && p.venue === venue);
        const pick = pickScenePhoto(mine, visit, last);
        if (!live) return;
        if (!pick) {
          setPhoto(null);
          return;
        }
        setPhoto(pick.hash);
        await lib.sceneSeen(key, venue, pick.hash, pick.reset);
        onRecord?.(pick.hash);
      } catch {
        if (live) setPhoto(null);
      }
    })();
    return () => {
      live = false;
    };
    // onRecord is the caller's; the visit decides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lib, key, venue, visit, recorded, last, round]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  return { photo, reload };
}

/** Takes in photos for one character and place (numbered on from the last); how many came in. */
async function addPhotos(lib: ReturnType<typeof useArt>, files: readonly File[], key: string, venue: string): Promise<{ added: number; failed: string[] }> {
  let added = 0;
  const failed: string[] = [];
  for (const f of files) {
    try {
      await lib.sceneImport(await readBytes(f), key, venue, undefined, new Date().toISOString());
      added++;
    } catch (e) {
      failed.push(`${f.name}: ${String(e)}`);
    }
  }
  return { added, failed };
}

/** The file chooser for one pair (several at once; on iPhone, Photos). */
function AddButton({ label, onFiles, primary }: { label: string; onFiles: (files: File[]) => void; primary?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant={primary ? 'primary' : 'secondary'} onClick={() => input.current?.click()}>
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        aria-label={label}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}

/**
 * 「この場面の写真を作る」 (docs/11 §12): the reference pictures and the prompt (T13-04), then taking in
 * photos for this character and place (on iPhone from Photos); they show at once.
 */
export function ScenePhotoSheet({ scene, onClose, onAdded }: { scene: VenueSceneView; onClose: () => void; onAdded: () => void }) {
  const lib = useArt();
  const [note, setNote] = useState<string | null>(null);
  const c = scene.character;
  if (!c) return null;
  const take = async (files: File[]) => {
    const r = await addPhotos(lib, files, c.key, scene.venue);
    setNote([t('scenePhoto.added', { n: r.added }), ...r.failed].join(' '));
    if (r.added > 0) onAdded();
  };
  return (
    <Sheet title={t('scenePhoto.make')} onClose={onClose} className="scene-photo-sheet" footer={<Button onClick={onClose}>{t('scenePhoto.close')}</Button>}>
      <p className="scene-photo-pair">{t('scenePhoto.pair', { name: c.name, spot: scene.title })}</p>
      <PromptTools character={c} venue={scene.venue} seed={scene.visit} />
      <p className="muted">{t('scenePhoto.howTo')}</p>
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

/** The album's 「場面の写真」 tab (docs/11 §12). */
export function AlbumScenes({ catalog }: { catalog: SceneCatalog }) {
  const lib = useArt();
  const [photos, setPhotos] = useState<readonly ScenePhoto[] | null>(null);
  const [who, setWho] = useState('');
  const [where, setWhere] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(() => void lib.scenes().then(setPhotos).catch(() => setPhotos([])), [lib]);
  useEffect(load, [load]);
  if (!photos) return null;
  const names = new Map(catalog.characters.map((c) => [c.key, c.name]));
  const spots = new Map(catalog.venues.map((v) => [v.id, v.name]));
  // Only the mains, and the places the save's setting shows.
  const shown = photos.filter((p) => names.has(p.contentKey) && spots.has(p.venue) && (who === '' || p.contentKey === who) && (where === '' || p.venue === where));
  const label = (p: ScenePhoto) => t('scenePhoto.label', { name: names.get(p.contentKey) ?? p.contentKey, spot: spots.get(p.venue) ?? p.venue, n: p.number });
  const items: ViewerItem[] = shown.map((p) => ({ hash: p.hash, url: lib.sceneUrl(p.hash), label: label(p) }));
  const view = async (i: number) => {
    setOpen(i);
    const p = shown[i];
    if (p && !p.seen) {
      await lib.sceneSeen(p.contentKey, p.venue, p.hash, false).catch(() => {});
      load();
    }
  };
  const fresh = shown.filter((p) => !p.seen).length;
  return (
    <>
      {open !== null && <ImageViewer items={items} start={open} onClose={() => setOpen(null)} />}
      <div className="album-head scene-album-head">
        <Picker
          label={t('album.who')}
          className="album-who"
          value={who}
          options={[{ id: '', label: t('album.everyone') }, ...catalog.characters.map((c) => ({ id: c.key, label: t('album.whoOption', { name: c.name, n: photos.filter((p) => p.contentKey === c.key && spots.has(p.venue)).length }) }))]}
          onChange={setWho}
        />
        <Picker
          label={t('scenePhoto.where')}
          className="album-where"
          value={where}
          options={[{ id: '', label: t('scenePhoto.everywhere') }, ...catalog.venues.map((v) => ({ id: v.id, label: v.name }))]}
          onChange={setWhere}
        />
        <p className="album-count">
          {t('scenePhoto.count')} <b className="big-num">{shown.length}</b>
          {fresh > 0 && <span className="scene-new-count">{t('scenePhoto.newCount', { n: fresh })}</span>}
        </p>
      </div>
      {catalog.venues.length === 0 ? (
        <p className="muted">{t('scenePhoto.closed')}</p>
      ) : (
        <>
          <div className="scene-album-actions">
            <Button variant="secondary" onClick={() => setAdding(true)}>
              {t('scenePhoto.add')}
            </Button>
          </div>
          {note && (
            <p className="note" role="status">
              {note}
            </p>
          )}
          {shown.length === 0 ? (
            <p className="muted">{t('scenePhoto.empty')}</p>
          ) : (
            <ul className="album-grid scene-album">
              {shown.map((p, i) => (
                <li key={`${p.contentKey}-${p.venue}-${p.number}`}>
                  <button type="button" onClick={() => void view(i)} aria-label={t('scenePhoto.open', { label: label(p) })}>
                    <img src={lib.sceneUrl(p.hash)} alt="" width={120} height={160} draggable={false} />
                    {!p.seen && <b className="scene-new">NEW</b>}
                    <span>{names.get(p.contentKey)}</span>
                    <span className="muted">
                      {spots.get(p.venue)} {String(p.number).padStart(2, '0')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {adding && (
        <SceneAddSheet
          catalog={catalog}
          initial={{ key: who || catalog.characters[0]?.key || '', venue: where || catalog.venues[0]?.id || '' }}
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

/** Adding photos without file names (docs/11 §12): the character and the place first, then the photos. */
function SceneAddSheet({ catalog, initial, onClose, onAdded }: { catalog: SceneCatalog; initial: { key: string; venue: string }; onClose: () => void; onAdded: (n: number) => void }) {
  const lib = useArt();
  const [key, setKey] = useState(initial.key);
  const [venue, setVenue] = useState(initial.venue);
  const [note, setNote] = useState<string | null>(null);
  const who = catalog.characters.find((c) => c.key === key);
  const take = async (files: File[]) => {
    const r = await addPhotos(lib, files, key, venue);
    setNote([t('scenePhoto.added', { n: r.added }), ...r.failed].join(' '));
    if (r.added > 0) onAdded(r.added);
  };
  return (
    <Sheet title={t('scenePhoto.add')} onClose={onClose} className="scene-photo-sheet" footer={<Button onClick={onClose}>{t('scenePhoto.close')}</Button>}>
      <Picker label={t('album.who')} value={key} options={catalog.characters.map((c) => ({ id: c.key, label: c.name }))} onChange={setKey} />
      <Picker label={t('scenePhoto.where')} value={venue} options={catalog.venues.map((v) => ({ id: v.id, label: v.name }))} onChange={setVenue} />
      {who && venue && <PromptTools character={who} venue={venue} seed={`album|${key}|${venue}`} />}
      <p className="muted">{t('scenePhoto.addHelp')}</p>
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
