/**
 * The album and the recollection (docs/02 §11.12, T6-07): the pictures seen and the memorial
 * pictures, by character, any time again; the events read, to read back (no effects).
 * @see docs/02_gdd.md §11.12
 */
import { useState } from 'react';
import type { AlbumData, MemorialData } from '../ipc/protocol.ts';
import { Memorials, type MemorialActions } from './Memorials.tsx';
import { t } from '../i18n/index.ts';
import { ArtImage } from '../art/ArtImage.tsx';
import { Icon } from '../ui/icons/index.ts';
import { ImageViewer, type ViewerItem } from '../art/ImageViewer.tsx';
import { dayLabel } from '../stage/Stage.tsx';
import { weekday } from '@etoile/core';
import { AlbumCollab, useAlbumCollab } from './AlbumCollab.tsx';

type Tab = 'pictures' | 'memorials' | 'collab' | 'events';

const dateText = (d: string) => `${d.slice(0, 4)}・${dayLabel(d, weekday(d))}`;

export function Album({
  data,
  onReplay,
  memorials,
  memorialActions,
}: {
  data: AlbumData;
  onReplay?: (eventId: string) => void;
  memorials?: MemorialData | null;
  memorialActions?: MemorialActions;
}) {
  const [tab, setTab] = useState<Tab>('pictures');
  // The collab pictures (T12-10), from learning.db when the app gives it.
  const collab = useAlbumCollab();
  const tabs: readonly Tab[] = ['pictures', ...(memorials && memorialActions ? (['memorials'] as const) : []), ...(collab ? (['collab'] as const) : []), 'events'];
  const [who, setWho] = useState<string | null>(null);
  const [open, setOpen] = useState<{ items: readonly ViewerItem[]; start: number } | null>(null);
  const shown = data.characters.filter((c) => who === null || c.id === who);
  const pictures = shown.flatMap((c) => c.pictures.map((p) => ({ ...p, name: c.name })));
  const events = shown.flatMap((c) => c.events.map((e) => ({ ...e, name: c.name })));
  // The pictures open full screen (T9-10): the album's in the order shown (←→ through them); a memorial picture alone.
  const items: ViewerItem[] = pictures.map((p) => ({ hash: p.hash, label: `${p.name}${p.kind === 'MEMORIAL' ? ` ${t('album.memorial')}` : ''}・${dateText(p.date)}` }));
  const viewer = open && (
    <ImageViewer
      items={open.items}
      start={open.start}
      onClose={() => setOpen(null)}
    />
  );
  return (
    <section className="album" aria-label={t('album.heading')}>
      {viewer}
      <div className="tabs" role="tablist">
        {tabs.map((x) => (
          <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>
            {x === 'collab' ? t('collab.album.tab') : t(`album.tab.${x}`)}
          </button>
        ))}
      </div>
      {tab === 'collab' && collab ? (
        <AlbumCollab api={collab} />
      ) : tab === 'memorials' && memorials && memorialActions ? (
        <Memorials data={memorials} actions={memorialActions} onOpen={(hash) => setOpen({ items: [{ hash, label: t('album.memorial') }], start: 0 })} />
      ) : (
      <>
      {/* Whose (T11-03): one select instead of a chip per character; the count in a big number. */}
      <div className="album-head">
        <label className="album-who">
          {t('album.who')}{' '}
          <select value={who ?? ''} onChange={(e) => setWho(e.target.value === '' ? null : e.target.value)}>
            <option value="">{t('album.everyone')}</option>
            {data.characters.map((c) => (
              <option key={c.id} value={c.id}>
                {t('album.whoOption', { name: c.name, n: tab === 'pictures' ? c.pictures.length : c.events.length })}
              </option>
            ))}
          </select>
        </label>
        <p className="album-count">
          {t(tab === 'pictures' ? 'album.count' : 'album.countEvents')} <b className="big-num">{tab === 'pictures' ? pictures.length : events.length}</b>
        </p>
      </div>
      {tab === 'pictures' ? (
        pictures.length === 0 ? (
          <>
            {/* The empty album (T11-03): locked cards waiting to be filled, not a bare line. */}
            <ul className="album-grid album-locked" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <li key={i}>
                  <span className="album-locked-card" title={t('album.locked')}>
                    <Icon name="lock" size={28} />
                  </span>
                </li>
              ))}
            </ul>
            <p className="muted">{t('album.noPictures')}</p>
          </>
        ) : (
          <ul className="album-grid">
            {pictures.map((p, i) => (
              <li key={p.hash}>
                <button type="button" onClick={() => setOpen({ items, start: i })} aria-label={t('album.open', { name: p.name, date: dateText(p.date) })}>
                  <ArtImage hash={p.hash} crop={null} width={120} height={160} label="" />
                  <span>
                    {p.name}
                    {p.kind === 'MEMORIAL' ? ` ${t('album.memorial')}` : ''}
                  </span>
                  <span className="muted">{dateText(p.date)}</span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : events.length === 0 ? (
        <p className="muted">{t('album.noEvents')}</p>
      ) : (
        <ul className="album-events">
          {events.map((e) => (
            <li key={e.id}>
              <span>{dateText(e.date)}</span> <span>{e.name}</span> <span>{e.title ?? e.id}</span>
              {onReplay && (
                <button type="button" onClick={() => onReplay(e.id)}>
                  {t('album.replay')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      </>
      )}
    </section>
  );
}
