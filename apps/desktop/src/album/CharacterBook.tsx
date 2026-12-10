/**
 * The album's 「図鑑」 tab (T21-01, docs/02 §17.5): a card a main with how full her book is; a tap
 * opens her sheet — each kind's count and, for the empty places, a short line of the picture that
 * would fit there (the game never calls an image AI, rule 8). An empty tier of the study has its 「＋」
 * beside the line (T17-10): the photo picker at once, into that tier, the count going up in place;
 * so do 「トレーニングの写真がほしい」 and 「クリア画像がほしい」 (T24-01).
 * @see docs/02_gdd.md §17.5, docs/06_ui_ux.md §4.14
 */
import { useCallback, useEffect, useState } from 'react';
import type { BookSaveEntry, SceneCatalog } from '../ipc/protocol.ts';
import { useArt } from '../art/library.ts';
import { t } from '../i18n/index.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { tapProps } from '../ui/feel.ts';
import { useAlbumCollab } from './AlbumCollab.tsx';
import { unlockOf, useUnlock } from '../ui/unlock.tsx';
import { PlusFile, addStudyPhotos, tierName } from './StudyPhotos.tsx';
import { bookOf, type BookEntry, type BookGap, type BookPhotos, type BookRow } from './book.ts';

/** How many empty places a kind lists before 「ほか n」. */
const GAPS_SHOWN = 3;

const gapName = (g: BookGap): string =>
  g.kind === 'base'
    ? t(`visual.slot.${g.id as 'MAIN'}`)
    : g.kind === 'memorial'
      ? t(`memorial.kind.${g.id as 'FIRST_WIN'}`)
      : g.kind === 'study' || g.kind === 'training' || g.kind === 'clear'
        ? tierName(Number(g.id))
        : (g.name ?? g.id);

/** The photos of art.db and the collab pictures of learning.db (empty when missing); `reload` reads them again. */
function useBookPhotos(): { photos: BookPhotos | null; reload: () => void } {
  const lib = useArt();
  const collab = useAlbumCollab();
  const [photos, setPhotos] = useState<BookPhotos | null>(null);
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN((x) => x + 1), []);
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
  }, [lib, collab, n]);
  return { photos, reload };
}

function Row({ row, name, onStudy }: { row: BookRow; name: string; onStudy: (tier: number, files: File[]) => void }) {
  const rest = row.gaps.length - GAPS_SHOWN;
  return (
    <li className="book-row">
      <div className="book-row-head">
        <span className="book-kind">{t(`book.kind.${row.kind}`)}</span>
        <b className="book-num">{row.places === null ? t('book.pictures', { n: row.pictures }) : t('book.count', { filled: row.filled, places: row.places })}</b>
      </div>
      {row.places !== null && row.places > 0 && <span className="book-bar" style={{ ['--fill' as string]: `${Math.round((100 * row.filled) / row.places)}%` }} aria-hidden="true" />}
      {row.kind === 'training' && row.gaps.length > 0 ? (
        // The training's two wishes side by side (T24-01): the sheet stays one screen on a small phone.
        <div className="book-plus-pair">
          {row.gaps.map((g) => (
            <div key={g.id} className="book-wish book-plus-row">
              <span>{t(`book.want.${g.kind as 'training' | 'clear'}`)}</span>
              <PlusFile label={t('studyPhoto.bookAdd', { name, tier: gapName(g) })} onFiles={(f) => onStudy(Number(g.id), f)} />
            </div>
          ))}
        </div>
      ) : null}
      {row.kind !== 'training' &&
        row.gaps.slice(0, GAPS_SHOWN).map((g) =>
        g.kind === 'study' ? (
          <div key={g.id} className="book-wish book-plus-row">
            <span>{t('book.wish', { name, what: gapName(g) })}</span>
            <PlusFile label={t('studyPhoto.bookAdd', { name, tier: gapName(g) })} onFiles={(f) => onStudy(Number(g.id), f)} />
          </div>
        ) : (
          <p key={g.id} className="book-wish">
            {t('book.wish', { name, what: gapName(g) })}
          </p>
        ),
      )}
      {row.kind !== 'training' && rest > 0 && <p className="book-wish muted">{t('book.more', { n: rest })}</p>}
    </li>
  );
}

/** The 「図鑑」 tab. @see docs/02 §17.5 */
export function CharacterBook({ save, catalog }: { save: readonly BookSaveEntry[]; catalog: SceneCatalog | undefined }) {
  const lib = useArt();
  const unlock = useUnlock();
  const { photos, reload } = useBookPhotos();
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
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
        <Sheet title={t('book.title', { name: sel.name })} onClose={() => {
            setOpen(null);
            setNote(null);
          }} className="book-sheet">
          <ul className="book-rows">
            {sel.rows.map((r) => (
              <Row
                key={r.kind}
                row={r}
                name={sel.name}
                onStudy={(tier, files) =>
                  void addStudyPhotos(lib, files, sel.key, tier).then((x) => {
                    setNote([t('studyPhoto.added', { n: x.added }), ...x.failed].join(' '));
                    unlock(unlockOf(x.urls));
                    reload();
                  })
                }
              />
            ))}
          </ul>
          {note && (
            <p className="note" role="status">
              {note}
            </p>
          )}
        </Sheet>
      )}
    </>
  );
}
