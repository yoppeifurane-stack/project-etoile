/**
 * The album's 「図鑑」 tab (T21-01, docs/02 §17.5): a card a main with how full her book is; a tap
 * opens her sheet — each kind's count and, for the empty places, a short line of the picture that
 * would fit there (the game never calls an image AI, rule 8).
 * @see docs/02_gdd.md §17.5, docs/06_ui_ux.md §4.14
 */
import { useEffect, useState } from 'react';
import type { BookSaveEntry, SceneCatalog } from '../ipc/protocol.ts';
import { useArt } from '../art/library.ts';
import { t } from '../i18n/index.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { tapProps } from '../ui/feel.ts';
import { useAlbumCollab } from './AlbumCollab.tsx';
import { tierName } from './StudyPhotos.tsx';
import { bookOf, type BookEntry, type BookGap, type BookPhotos, type BookRow } from './book.ts';

/** How many empty places a kind lists before 「ほか n」. */
const GAPS_SHOWN = 3;

const gapName = (g: BookGap): string =>
  g.kind === 'base'
    ? t(`visual.slot.${g.id as 'MAIN'}`)
    : g.kind === 'memorial'
      ? t(`memorial.kind.${g.id as 'FIRST_WIN'}`)
      : g.kind === 'study'
        ? tierName(Number(g.id))
        : (g.name ?? g.id);

/** The photos of art.db and the collab pictures of learning.db, read once (empty when missing). */
function useBookPhotos(): BookPhotos | null {
  const lib = useArt();
  const collab = useAlbumCollab();
  const [photos, setPhotos] = useState<BookPhotos | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([
      lib.scenes().catch(() => []),
      lib.studyPhotos().catch(() => []),
      collab ? collab.list().catch(() => []) : Promise.resolve([]),
    ]).then(([scenes, study, items]) => {
      if (live) setPhotos({ scenes, study, collab: items.map((i) => i.request) });
    });
    return () => {
      live = false;
    };
  }, [lib, collab]);
  return photos;
}

function Row({ row, name }: { row: BookRow; name: string }) {
  const rest = row.gaps.length - GAPS_SHOWN;
  return (
    <li className="book-row">
      <div className="book-row-head">
        <span className="book-kind">{t(`book.kind.${row.kind}`)}</span>
        <b className="book-num">{row.places === null ? t('book.pictures', { n: row.pictures }) : t('book.count', { filled: row.filled, places: row.places })}</b>
      </div>
      {row.places !== null && row.places > 0 && <span className="book-bar" style={{ ['--fill' as string]: `${Math.round((100 * row.filled) / row.places)}%` }} aria-hidden="true" />}
      {row.gaps.slice(0, GAPS_SHOWN).map((g) => (
        <p key={g.id} className="book-wish">
          {t('book.wish', { name, what: gapName(g) })}
        </p>
      ))}
      {rest > 0 && <p className="book-wish muted">{t('book.more', { n: rest })}</p>}
    </li>
  );
}

/** The 「図鑑」 tab. @see docs/02 §17.5 */
export function CharacterBook({ save, catalog }: { save: readonly BookSaveEntry[]; catalog: SceneCatalog | undefined }) {
  const photos = useBookPhotos();
  const [open, setOpen] = useState<string | null>(null);
  if (!photos) return null;
  const book = bookOf(save, catalog, photos);
  const sel: BookEntry | undefined = book.find((b) => b.key === open);
  return (
    <>
      <ul className="book-grid">
        {book.map((b) => (
          <li key={b.key}>
            <button type="button" className="book-card" aria-label={t('book.open', { name: b.name, filled: b.filled, places: b.places })} {...tapProps({ onClick: () => setOpen(b.key) })}>
              <span className="book-name">{b.name}</span>
              <span className="book-total">{t('book.count', { filled: b.filled, places: b.places })}</span>
              <span className="book-bar" style={{ ['--fill' as string]: `${b.places ? Math.round((100 * b.filled) / b.places) : 0}%` }} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {sel && (
        <Sheet title={t('book.title', { name: sel.name })} onClose={() => setOpen(null)} className="book-sheet">
          <ul className="book-rows">
            {sel.rows.map((r) => (
              <Row key={r.kind} row={r} name={sel.name} />
            ))}
          </ul>
        </Sheet>
      )}
    </>
  );
}
