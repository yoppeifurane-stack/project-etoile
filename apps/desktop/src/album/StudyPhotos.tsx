/**
 * Study photos in the album (ADR-023, docs/11 §13, T17-02): the 「勉強会の写真」 tab — by character
 * and by tier, the count, NEW on the ones not seen, the full-screen viewer, taking one off — and
 * her photos' sheet (T17-10): a row a tier the setting shows, with its 「＋」 that opens the photo
 * picker at once (on iPhone Photos) and takes them into that tier; a drop on the row does the same
 * on a Mac. Opened from the study's entrance, this tab and (its 「＋」 alone) the book. Tiers above the save's fan-service setting are neither shown nor counted. The
 * photos live in art.db and `art/study/` (every save); the game never calls an image AI (rule 8).
 * @see docs/11_art_pipeline.md §13, docs/02_gdd.md §10.13
 */
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { SCENE_VENUE_TIER } from '@etoile/core';
import type { SceneCatalog } from '../ipc/protocol.ts';
import { useArt, type ScenePhoto, type StudyPhoto } from '../art/library.ts';
import { unlockOf, useUnlock } from '../ui/unlock.tsx';
import { ImageViewer, type ViewerItem } from '../art/ImageViewer.tsx';
import { readBytes } from '../players/VisualTab.tsx';
import { t } from '../i18n/index.ts';
import { Button, Picker } from '../ui/controls.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { Icon } from '../ui/icons/index.ts';

type StudyTierN = 1 | 2 | 3 | 4;
/** A tier's name in the album (段階1 私服 …). */
export const tierName = (x: number): string => t(`studyPhoto.tierName.${Math.min(4, Math.max(1, x)) as StudyTierN}`);
/** When a tier shows in the session, in a few words (T17-10: 「中盤に出ます」). */
const tierHelp = (x: number): string => t(`studyPhoto.tierHelp.${Math.min(4, Math.max(1, x)) as StudyTierN}`);
const ACCEPT = 'image/png,image/jpeg,image/webp';
/** How many of a tier's photos its row shows small (the newest first), then 「+n」. */
export const ROW_THUMBS = 4;

/** The tiers the setting shows (1..cap; 4 only at 3). */
export function studyTiersShown(cap: number): number[] {
  return [1, 2, 3, 4].filter((x) => x <= cap);
}

/** Takes in photos for one character and tier (numbered on from the last); how many came in. */
export async function addStudyPhotos(lib: ReturnType<typeof useArt>, files: readonly File[], key: string, tier: number): Promise<{ added: number; failed: string[]; urls: string[] }> {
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
  /** The sheet of 「写真を追加」: her key, '' for the cards of 「全員」 (T17-10). */
  const [adding, setAdding] = useState<string | null>(null);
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
            <Button variant="secondary" onClick={() => setAdding(who)}>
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
      {adding !== null && cap > 0 && (
        <StudyAddFlow
          catalog={catalog}
          cap={cap}
          photos={allowed}
          start={adding}
          onClose={() => {
            setAdding(null);
            load();
          }}
        />
      )}
    </>
  );
}

/**
 * The 「＋」 of a tier: a button that opens the photo picker at once (on iPhone Photos; several at
 * a time) — the hidden `<input type="file" multiple>` of 「まとめて追加」 and the scene photos.
 * @see docs/06 §4.15
 */
export function PlusFile({ label, onFiles, className = '' }: { label: string; onFiles: (files: File[]) => void; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={`study-plus ${className}`.trim()} aria-label={label} onClick={() => input.current?.click()}>
        <Icon name="plus" size={22} />
      </button>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}

/** Her scene photos that count in a tier of the study (docs/11 §13: the spots' tiers). */
export function sceneCountIn(scenes: readonly Pick<ScenePhoto, 'contentKey' | 'venue'>[], key: string, tier: number): number {
  return scenes.filter((p) => p.contentKey === key && SCENE_VENUE_TIER[p.venue] === tier).length;
}

/**
 * Her photos' sheet (T17-10, docs/06 §4.15): 「{name}の写真」, a row a tier the setting shows — its
 * name and a few words, the count (and 「場面 +m」), the newest photos small (4, then 「+n」; a tap opens
 * the viewer), and 「＋」 that takes photos into that tier at once. A drop on the row does the same.
 * No pickers, no long help, no taking off (the album's grid does that). `onBack` adds 「‹ ほかのキャラ」.
 * @see docs/06 §4.15, docs/11 §13
 */
export function StudyPhotoSheet({ who, cap, onClose, onBack }: { who: { key: string; name: string }; cap: number; onClose: () => void; onBack?: () => void }) {
  const lib = useArt();
  const unlock = useUnlock();
  const [photos, setPhotos] = useState<readonly StudyPhoto[] | null>(null);
  const [scenes, setScenes] = useState<readonly ScenePhoto[]>([]);
  const [notes, setNotes] = useState<Readonly<Record<number, string>>>({});
  const [over, setOver] = useState<number | null>(null);
  const [view, setView] = useState<{ tier: number; at: number } | null>(null);
  const load = useCallback(() => {
    void lib.studyPhotos().then((all) => setPhotos(all.filter((p) => p.contentKey === who.key))).catch(() => setPhotos([]));
    void lib.scenes().then(setScenes).catch(() => setScenes([]));
  }, [lib, who.key]);
  useEffect(load, [load]);
  const take = async (tier: number, files: readonly File[]) => {
    const r = await addStudyPhotos(lib, files, who.key, tier);
    setNotes((n) => ({ ...n, [tier]: [t('studyPhoto.added', { n: r.added }), ...r.failed].join(' ') }));
    unlock(unlockOf(r.urls));
    load();
  };
  const ofTier = (x: number) => (photos ?? []).filter((p) => p.tier === x).sort((a, b) => b.number - a.number);
  const viewing = view ? ofTier(view.tier) : [];
  const items: ViewerItem[] = viewing.map((p) => ({ hash: p.hash, url: lib.studyUrl(p.hash), label: t('studyPhoto.label', { name: who.name, tier: p.tier, n: p.number }) }));
  const open = async (tier: number, at: number) => {
    setView({ tier, at });
    const p = ofTier(tier)[at];
    if (p && !p.seen) {
      await lib.studySeen(who.key, tier, p.hash, false).catch(() => {});
      load();
    }
  };
  const drop = (tier: number) => (e: DragEvent<HTMLLIElement>) => {
    e.preventDefault();
    setOver(null);
    const files = [...e.dataTransfer.files];
    if (files.length) void take(tier, files);
  };
  return (
    <Sheet title={t('studyPhoto.sheetTitle', { name: who.name })} onClose={onClose} className="study-photo-sheet" footer={<Button onClick={onClose}>{t('scenePhoto.close')}</Button>}>
      {view && <ImageViewer items={items} start={view.at} onClose={() => setView(null)} />}
      {onBack && (
        <Button variant="plain" className="study-sheet-back" onClick={onBack}>
          {t('studyPhoto.others')}
        </Button>
      )}
      <ul className="study-tier-rows">
        {studyTiersShown(cap).map((x) => {
          const list = ofTier(x);
          const fromScenes = sceneCountIn(scenes, who.key, x);
          const rest = list.length - ROW_THUMBS;
          return (
            <li
              key={x}
              className={`study-tier-row${over === x ? ' over' : ''}`}
              data-tier={x}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(x);
              }}
              onDragLeave={() => setOver((o) => (o === x ? null : o))}
              onDrop={drop(x)}
            >
              <div className="study-tier-head">
                <span className="study-tier-name">
                  <b>{tierName(x)}</b>
                  <span className="muted">{tierHelp(x)}</span>
                </span>
                <span className="study-tier-count">
                  <b className="ds-num">{t('studyPhoto.n', { n: list.length })}</b>
                  {fromScenes > 0 && <span className="muted">{t('studyPhoto.sceneMore', { n: fromScenes })}</span>}
                </span>
                <PlusFile label={t('studyPhoto.addTo', { tier: tierName(x) })} onFiles={(f) => void take(x, f)} />
              </div>
              {list.length > 0 && (
                <ul className="study-tier-thumbs">
                  {list.slice(0, ROW_THUMBS).map((p, i) => (
                    <li key={p.hash}>
                      <button type="button" onClick={() => void open(x, i)} aria-label={t('scenePhoto.open', { label: t('studyPhoto.label', { name: who.name, tier: p.tier, n: p.number }) })}>
                        <img src={lib.studyUrl(p.hash)} alt="" width={60} height={80} draggable={false} />
                        {!p.seen && <b className="scene-new">NEW</b>}
                      </button>
                    </li>
                  ))}
                  {rest > 0 && (
                    <li>
                      <button type="button" className="study-tier-more" onClick={() => void open(x, ROW_THUMBS)} aria-label={t('studyPhoto.moreOf', { n: rest, tier: tierName(x) })}>
                        {t('studyPhoto.more', { n: rest })}
                      </button>
                    </li>
                  )}
                </ul>
              )}
              {notes[x] && (
                <p className="note study-tier-note" role="status">
                  {notes[x]}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

/**
 * The album's 「写真を追加」 (T17-10): with a character chosen, her sheet; for 「全員」 first the mains'
 * cards (name and count), then the one pressed — with 「‹ ほかのキャラ」 back to the cards.
 */
function StudyAddFlow({ catalog, cap, photos, start, onClose }: { catalog: SceneCatalog; cap: number; photos: readonly StudyPhoto[]; start: string; onClose: () => void }) {
  const [key, setKey] = useState(start);
  const her = catalog.characters.find((c) => c.key === key);
  if (her) return <StudyPhotoSheet who={her} cap={cap} onClose={onClose} {...(start === '' ? { onBack: () => setKey('') } : {})} />;
  return (
    <Sheet title={t('studyPhoto.pickWho')} onClose={onClose} className="study-photo-sheet study-who-sheet" footer={<Button onClick={onClose}>{t('scenePhoto.close')}</Button>}>
      <ul className="study-cards study-who-cards">
        {catalog.characters.map((c) => {
          const n = photos.filter((p) => p.contentKey === c.key).length;
          return (
            <li key={c.key}>
              <button type="button" className="study-card-pick study-who-card" onClick={() => setKey(c.key)} aria-label={t('studyPhoto.whoCard', { name: c.name, n })}>
                <b className="study-card-name">{c.name}</b>
                <span className="study-card-count">{t('study.photos', { n })}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
