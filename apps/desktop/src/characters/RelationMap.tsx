/**
 * The relation map (T22-02, docs/02 §17.8, docs/06 §4.14): one main's ties with the others — friends,
 * rivals, the one looking after her or whom she looks after, the teasing — each with the other's face,
 * a short line and her affinity with the GM; her own affinity on top. A column for a phone.
 * @see docs/02_gdd.md §17.8
 */
import type { CharactersData, ClubRef } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { PlayerPicture } from '../players/Portrait.tsx';
import { Sheet } from '../ui/Sheet.tsx';

type Unique = CharactersData['unique'][number];
type Kind = CharactersData['relations'][number]['kind'];
const ORDER: readonly Kind[] = ['FRIEND', 'RIVAL', 'CARE', 'TEASE'];
const KIND_KEY = { FRIEND: 'relations.kind.FRIEND', RIVAL: 'relations.kind.RIVAL', CARE: 'relations.kind.CARE_A', TEASE: 'relations.kind.TEASE' } as const;

export interface Tie {
  readonly with: Unique;
  readonly kind: Kind;
  /** CARE: whether she is the one who looks after (a), or is looked after (b). */
  readonly caring: boolean;
  readonly note: string;
}

/**
 * Her ties, in the kinds' order and then the other's name. @see docs/02_gdd.md §17.8
 */
export function tiesOf(data: Pick<CharactersData, 'unique' | 'relations'>, id: string): Tie[] {
  const byId = new Map(data.unique.map((c) => [c.id, c]));
  return data.relations
    .filter((r) => r.a === id || r.b === id)
    .flatMap((r) => {
      const other = byId.get(r.a === id ? r.b : r.a);
      return other ? [{ with: other, kind: r.kind, caring: r.a === id, note: r.note }] : [];
    })
    .sort((x, y) => ORDER.indexOf(x.kind) - ORDER.indexOf(y.kind) || (x.with.nickname < y.with.nickname ? -1 : 1));
}

function Face({ c, club }: { c: Unique; club: Pick<ClubRef, 'colors'> }) {
  return c.portrait ? <PlayerPicture p={{ portrait: c.portrait, art: c.art, jersey: c.jersey }} slot="ICON" club={c.club ?? club} size={44} /> : <span className="relation-face-none" />;
}

/** The map as a sheet. @see docs/06_ui_ux.md §4.14 */
export function RelationMap({ c, data, onClose }: { c: Unique; data: CharactersData; onClose: () => void }) {
  const ties = tiesOf(data, c.id);
  const affinity = (x: Unique) => (x.affinity !== undefined ? t('relations.affinity', { n: x.affinity }) : t('relations.noAffinity'));
  return (
    <Sheet title={t('relations.title', { name: c.nickname })} onClose={onClose} className="relation-sheet">
      <div className="relation-me ds-panel">
        <Face c={c} club={data.userClub} />
        <b>{c.nickname}</b>
        <span className="ds-chip-static">{affinity(c)}</span>
      </div>
      {ties.length === 0 ? (
        <p className="muted">{t('relations.none')}</p>
      ) : (
        <ul className="ds-rowcards relation-list" aria-label={t('relations.title', { name: c.nickname })}>
          {ties.map((x) => (
            <li key={x.with.id} className={`ds-rowcard relation-row relation-${x.kind}`}>
              <Face c={x.with} club={data.userClub} />
              <span className="relation-body">
                <span className="relation-head">
                  <b>{x.with.nickname}</b>
                  <span className="ds-chip-static relation-kind">{t(x.kind === 'CARE' ? (x.caring ? 'relations.kind.CARE_A' : 'relations.kind.CARE_B') : KIND_KEY[x.kind])}</span>
                </span>
                <span className="relation-note">{x.note}</span>
              </span>
              <span className="relation-affinity ds-num">{affinity(x.with)}</span>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
