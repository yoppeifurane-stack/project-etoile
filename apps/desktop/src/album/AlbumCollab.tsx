/**
 * The album's collab section (ADR-016, docs/02 §10.11, docs/06 §4.18, T12-10): the finished
 * collab pictures with both names, the scene's title and the rarity; full screen in the viewer
 * (T9-10); one can be fixed as the home's background (otherwise today's picture on a day the goal
 * is met).
 * @see docs/02_gdd.md §10.11, docs/11_art_pipeline.md §11
 */
import { createContext, useContext, useEffect, useState } from 'react';
import type { CollabRequestRow } from '@etoile/persistence';
import type { CollabCard } from '../worker/collab.ts';
import { ImageViewer, type ViewerItem } from '../art/ImageViewer.tsx';
import { t } from '../i18n/index.ts';

/** A finished collab picture as the album shows it. */
export interface AlbumCollabItem {
  readonly request: CollabRequestRow;
  readonly card: CollabCard | undefined;
  readonly url: string;
}

/** What the album needs of learning.db (given by the app; null outside a game). */
export interface AlbumCollabApi {
  list(): Promise<readonly AlbumCollabItem[]>;
  /** Fixes one as the home's background; null takes the fixed one off. */
  setFavorite(requestId: number | null): Promise<void>;
}

export const AlbumCollabContext = createContext<AlbumCollabApi | null>(null);

/** The album's collab tab. */
export function AlbumCollab({ api }: { api: AlbumCollabApi }) {
  const [items, setItems] = useState<readonly AlbumCollabItem[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const load = () => void api.list().then(setItems).catch(() => setItems([]));
  useEffect(load, [api]);
  if (!items) return null;
  const label = (i: AlbumCollabItem) => {
    const c = i.card;
    return `${i.request.rarity} ${t('collab.album.row', { a: c?.partnerName ?? i.request.partner, b: c?.guestName ?? i.request.guest })}「${c?.sceneTitle ?? i.request.scene}」`;
  };
  const viewer: ViewerItem[] = items.map((i) => ({ hash: i.request.artHash ?? '', url: i.url, label: label(i) }));
  const fix = async (id: number | null) => {
    await api.setFavorite(id);
    load();
  };
  return (
    <>
      {open !== null && <ImageViewer items={viewer} start={open} onClose={() => setOpen(null)} />}
      <div className="album-head">
        <p className="album-count">
          {t('collab.album.count')} <b className="big-num">{items.length}</b>
        </p>
      </div>
      {items.length === 0 ? (
        <p className="muted">{t('collab.album.empty')}</p>
      ) : (
        <>
          <p className="muted collab-album-help">{t('collab.album.homeHelp')}</p>
          <ul className="album-grid collab-album">
            {items.map((i, n) => (
              <li key={i.request.requestId} className={`rarity-${i.request.rarity}`}>
                <button
                  type="button"
                  onClick={() => setOpen(n)}
                  aria-label={t('collab.album.open', { a: i.card?.partnerName ?? i.request.partner, b: i.card?.guestName ?? i.request.guest, scene: i.card?.sceneTitle ?? i.request.scene })}
                >
                  <img src={i.url} alt="" width={120} height={160} draggable={false} />
                  <span>
                    <b className={`collab-badge rarity-${i.request.rarity}`}>{i.request.rarity}</b> {t('collab.album.row', { a: i.card?.partnerName ?? i.request.partner, b: i.card?.guestName ?? i.request.guest })}
                  </span>
                  <span className="muted">{i.card?.sceneTitle ?? i.request.scene}</span>
                </button>
                {i.request.favorite ? (
                  <button type="button" className="collab-home on" aria-pressed="true" onClick={() => void fix(null)}>
                    {t('collab.album.homeOff')}
                  </button>
                ) : (
                  <button type="button" className="collab-home" onClick={() => void fix(i.request.requestId)}>
                    {t('collab.album.home')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** The album's collab api from the context (null: no learning.db). */
export const useAlbumCollab = () => useContext(AlbumCollabContext);
