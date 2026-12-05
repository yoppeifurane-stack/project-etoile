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
import { useArt, wholeUrl } from '../art/library.ts';
import { dayLabel } from '../stage/Stage.tsx';
import { weekday } from '@etoile/core';

type Tab = 'pictures' | 'memorials' | 'events';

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
  const [who, setWho] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const lib = useArt();
  const shown = data.characters.filter((c) => who === null || c.id === who);
  const pictures = shown.flatMap((c) => c.pictures.map((p) => ({ ...p, name: c.name })));
  const events = shown.flatMap((c) => c.events.map((e) => ({ ...e, name: c.name })));
  if (open)
    return (
      <section className="album-viewer" aria-label={t('album.viewer')}>
        <button type="button" className="stage-back" aria-label={t('album.close')} onClick={() => setOpen(null)}>
          <img className="stage-art" src={wholeUrl(lib, open)} alt="" draggable={false} />
        </button>
      </section>
    );
  return (
    <section className="album" aria-label={t('album.heading')}>
      <div className="tabs" role="tablist">
        {(memorials && memorialActions ? (['pictures', 'memorials', 'events'] as const) : (['pictures', 'events'] as const)).map((x) => (
          <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>
            {t(`album.tab.${x}`)}
          </button>
        ))}
      </div>
      {tab === 'memorials' && memorials && memorialActions ? (
        <Memorials data={memorials} actions={memorialActions} onOpen={setOpen} />
      ) : (
      <>
      <div className="album-who" role="group" aria-label={t('album.who')}>
        <button type="button" aria-pressed={who === null} onClick={() => setWho(null)}>
          {t('album.everyone')}
        </button>
        {data.characters.map((c) => (
          <button key={c.id} type="button" aria-pressed={who === c.id} onClick={() => setWho(c.id)}>
            {c.name}（{tab === 'pictures' ? c.pictures.length : c.events.length}）
          </button>
        ))}
      </div>
      {tab === 'pictures' ? (
        pictures.length === 0 ? (
          <p className="muted">{t('album.noPictures')}</p>
        ) : (
          <ul className="album-grid">
            {pictures.map((p) => (
              <li key={p.hash}>
                <button type="button" onClick={() => setOpen(p.hash)} aria-label={t('album.open', { name: p.name, date: dateText(p.date) })}>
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
