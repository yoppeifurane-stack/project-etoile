/**
 * A collab request's sheet (ADR-016, docs/11 §11, docs/06 §4.15, T12-09): the two characters'
 * base pictures, a short line of the picture wanted (T16-02: no English prompt, no reference
 * pictures written out), and taking in the picture made (on iPhone from Photos). The desktop's
 * bulk add also knows `collab_<id>.png`.
 * @see docs/11_art_pipeline.md §11, docs/06_ui_ux.md §4.15
 */
import { createPortal } from 'react-dom';
import { createContext, useEffect, useRef, useState } from 'react';
import type { CollabRequestRow } from '@etoile/persistence';
import type { CollabCard, CollabRequestKeys, CollabSheetData } from '../worker/collab.ts';
import type { LearningApi } from './api.ts';
import { copyText } from '../ui/clipboard.ts';
import { useArt, wholeUrl } from '../art/library.ts';
import { unlockOf, useUnlock } from '../ui/unlock.tsx';
import { readBytes } from '../players/VisualTab.tsx';
import { t } from '../i18n/index.ts';
import { tapProps } from '../ui/feel.ts';

/** The worker side: a request's labels. */
export interface CollabSheetApi {
  sheet(r: CollabRequestRow): Promise<CollabSheetData>;
}

/** The base picture of a main character (art.db presets, slot MAIN, variant ''), if any. */
async function basePicture(lib: ReturnType<typeof useArt>, key: string): Promise<string | null> {
  const p = (await lib.presets(key)).find((x) => x.slot === 'MAIN' && x.variant === '');
  return p ? p.hash : null;
}

/** The file name a picture for a request is recognised by in the bulk add (`collab_<id>.png`). */
export const collabFileName = (id: number) => `collab_${id}.png`;

/** `collab_<id>.<png|jpg|jpeg|webp>` → the request's id (null: not a collab picture). */
export function collabIdOf(name: string): number | null {
  const m = /^collab_(\d+)\.(png|jpe?g|webp)$/i.exec(name.trim());
  return m ? Number(m[1]) : null;
}

/** The short line of the picture wanted (T16-02), in Japanese, from the card's labels. */
export function collabWish(c: CollabCard): string {
  return t('collab.sheet.wish', { a: c.partnerName, b: c.guestName, scene: c.sceneTitle, place: c.placeJa, costume: c.costumeJa, pose: c.poseJa, framing: c.framingJa });
}

export function CollabSheet({
  api,
  sheetApi,
  request,
  onClose,
  onChanged,
}: {
  api: LearningApi;
  sheetApi: CollabSheetApi;
  request: CollabRequestRow;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const lib = useArt();
  const unlock = useUnlock();
  const [data, setData] = useState<CollabSheetData | null>(null);
  const [refs, setRefs] = useState<{ a: string | null; b: string | null } | null>(null);
  const [art, setArt] = useState<string | null>(request.artHash);
  const [note, setNote] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void sheetApi.sheet(request).then(setData);
    void Promise.all([basePicture(lib, request.partner), basePicture(lib, request.guest)]).then(([a, b]) => setRefs({ a, b }));
  }, [api, sheetApi, request, lib]);
  const copy = async () => setNote((await copyText(data ? collabWish(data.card) : '')) ? t('collab.sheet.copied') : t('collab.sheet.copyFailed'));
  const take = async (f: File) => {
    try {
      const stored = await lib.collabImport(await readBytes(f));
      await api.setRequestArt(request.requestId, stored.hash);
      setArt(stored.hash);
      setNote(t('collab.sheet.imported'));
      unlock(unlockOf([lib.collabUrl(stored.hash)]));
      onChanged?.();
    } catch (e) {
      setNote(t('collab.sheet.failed', { error: String(e) }));
    }
  };
  const card = data?.card;
  const ref = (hash: string | null | undefined, name: string, label: string) => (
    <figure className="collab-ref">
      {hash ? <img src={wholeUrl(lib, hash)} alt={t('collab.sheet.refAlt', { name })} /> : <span className="collab-ref-none">{t('collab.sheet.noBase')}</span>}
      <figcaption>
        {label} {name}
      </figcaption>
    </figure>
  );
  return createPortal(
    <div className="collab-draw" role="dialog" aria-modal="true" aria-label={t('collab.sheet.title')}>
      <div className="collab-draw-panel collab-sheet">
        <p className="collab-draw-title">
          {t('collab.sheet.title')} <span className={`collab-badge rarity-${request.rarity}`}>{request.rarity}</span>
        </p>
        {card && (
          <p className="collab-sheet-head">
            {card.partnerName} × {card.guestName}「{card.sceneTitle}」
          </p>
        )}
        {art ? (
          <img className="collab-sheet-art" src={lib.collabUrl(art)} alt={t('collab.sheet.artAlt')} />
        ) : (
          <>
            <div className="collab-refs">
              {ref(refs?.a, card?.partnerName ?? request.partner, '1')}
              {ref(refs?.b, card?.guestName ?? request.guest, '2')}
            </div>
            {card && <p className="collab-wish">{collabWish(card)}</p>}
          </>
        )}
        <div className="collab-sheet-actions">
          {!art && (
            <button type="button" disabled={!data} onClick={() => void copy()}>
              {t('collab.sheet.copyWish')}
            </button>
          )}
          <button type="button" className={art ? '' : 'primary'} {...tapProps({ onClick: () => file.current?.click() }, art ? 'tap' : 'decide')}>
            {art ? t('collab.sheet.replace') : t('collab.sheet.import')}
          </button>
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            aria-label={t('collab.sheet.import')}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void take(f);
              e.target.value = '';
            }}
          />
        </div>
        {note && (
          <p className="note" role="status">
            {note}
          </p>
        )}
        {!art && <p className="note">{t('collab.sheet.howTo', { file: collabFileName(request.requestId) })}</p>}
        <div className="collab-draw-actions">
          <button type="button" onClick={onClose}>
            {t('collab.sheet.close')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** A stored request's keys, as the worker's labels take them. */
export function collabKeys(r: CollabRequestRow): CollabRequestKeys {
  return { partner: r.partner, guest: r.guest, scene: r.scene, costume: r.costume, pose: r.pose, framing: r.framing, rarity: r.rarity, fanService: r.fanService };
}

/**
 * Records a collab picture for a request by its id (the bulk add's `collab_<id>.png`, T12-09);
 * false when there is no such request. Null outside a game with learning.db.
 */
export const CollabArtContext = createContext<((id: number, hash: string) => Promise<boolean>) | null>(null);
