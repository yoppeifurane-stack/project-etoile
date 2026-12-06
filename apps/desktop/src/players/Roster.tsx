/**
 * The team (docs/06 §4.2, T12-14): the players as picture cards (3 × 3, nine to a page; her picture
 * over most of the card, the name on a band, the OVR's rank top left, the hearts of a main
 * character, the position and the OVR; a main character's card in gold) or as a list of row cards
 * (sorting from the round button at the top right). Filter chips: everyone, the main characters,
 * offense, defense. A card or a row opens the player's detail (with the order shown, for its
 * arrows). A picture dropped on a row becomes the player's main picture (desktop, T3-14).
 * @see docs/06_ui_ux.md §4.2
 */
import { useMemo, useState, type DragEvent } from 'react';
import type { RosterData, RosterPlayer } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { AbilityChip, RankBadge, tk } from './parts.tsx';
import { ConditionIcon, Gauge } from '../ui/status.tsx';
import { PlayerPicture } from './Portrait.tsx';
import { Button, FilterChip, PageNav, Picker } from '../ui/controls.tsx';
import { FaceRing } from '../ui/game.tsx';
import { Icon } from '../ui/icons/Icon.tsx';

const UNITS = {
  OFFENSE: ['QB', 'RB', 'FB', 'WR', 'TE', 'OT', 'OG', 'C'],
  DEFENSE: ['DE', 'DT', 'OLB', 'ILB', 'CB', 'S'],
  SPECIAL: ['K', 'P'],
} as const;
const POSITION_ORDER: readonly string[] = [...UNITS.OFFENSE, ...UNITS.DEFENSE, ...UNITS.SPECIAL];
const CONDITION_ORDER = ['AWFUL', 'POOR', 'NORMAL', 'GOOD', 'GREAT'];

/** The cards on one page. */
export const CARDS_PER_PAGE = 9;
/** The rows on one page of the list (five fit the iPhone SE without scrolling, ADR-015). */
export const ROWS_PER_PAGE = 5;

export type RosterFilter = 'ALL' | 'MAIN' | 'OFFENSE' | 'DEFENSE';
const FILTERS: readonly RosterFilter[] = ['ALL', 'MAIN', 'OFFENSE', 'DEFENSE'];

type SortKey = 'no' | 'name' | 'pos' | 'age' | 'ovr' | 'condition' | 'fatigue' | 'morale' | 'scheme';
const SORTS: readonly SortKey[] = ['pos', 'ovr', 'no', 'name', 'age', 'condition', 'fatigue', 'morale', 'scheme'];
/** Best first for these (the others from the smallest). */
const DESC: ReadonlySet<SortKey> = new Set(['ovr', 'scheme', 'condition', 'morale']);

const value = (p: RosterPlayer, k: SortKey): number | string => {
  switch (k) {
    case 'no':
      return p.jersey ?? 999;
    case 'name':
      return p.name;
    case 'pos':
      return POSITION_ORDER.indexOf(p.position);
    case 'age':
      return p.age;
    case 'ovr':
      return p.ovr;
    case 'condition':
      return CONDITION_ORDER.indexOf(p.condition);
    case 'fatigue':
      return p.fatigue;
    case 'morale':
      return p.morale;
    case 'scheme':
      return p.schemeFit?.fit ?? -1;
  }
};

const passes = (p: RosterPlayer, f: RosterFilter) =>
  f === 'ALL' ||
  (f === 'MAIN' && p.character?.main === true) ||
  ((f === 'OFFENSE' || f === 'DEFENSE') && (UNITS[f] as readonly string[]).includes(p.position));

/** The players shown, in their order: the filter, then the sort (ties: position, OVR, id). */
export function rosterOrder(players: readonly RosterPlayer[], filter: RosterFilter, sort: SortKey = 'pos'): RosterPlayer[] {
  const desc = DESC.has(sort);
  return players
    .filter((p) => passes(p, filter))
    .sort((a, b) => {
      const [x, y] = [value(a, sort), value(b, sort)];
      const d = x < y ? -1 : x > y ? 1 : 0;
      return (
        (desc ? -d : d) ||
        POSITION_ORDER.indexOf(a.position) - POSITION_ORDER.indexOf(b.position) ||
        b.ovr - a.ovr ||
        (a.id < b.id ? -1 : 1)
      );
    });
}

/** The hearts of a main character's affinity (1–5). */
export function Hearts({ level }: { level: number }) {
  return (
    <span className="ds-hearts" role="img" aria-label={t('team.hearts', { n: level })}>
      {Array.from({ length: 5 }, (_, i) => (
        <span key={i} className={i < level ? 'on' : ''} aria-hidden="true">
          <Icon name="heart" size={12} />
        </span>
      ))}
    </span>
  );
}

/** One picture card. */
function TeamCard({ p, club, onOpen }: { p: RosterPlayer; club: RosterData['club']; onOpen: () => void }) {
  const main = p.character?.main === true;
  return (
    <button
      type="button"
      className={`team-card${main ? ' main' : ''}`}
      aria-label={t('team.cardLabel', { name: p.name, pos: p.position, ovr: p.ovr, rank: p.ovrRank })}
      onClick={onOpen}
    >
      <span className="team-card-picture" aria-hidden="true">
        <PlayerPicture p={{ portrait: p.portrait, art: p.art, jersey: p.jersey }} slot="CARD" club={club} size={150} />
      </span>
      <span className="team-card-rank">
        <RankBadge rank={p.ovrRank} />
      </span>
      {main && p.character && (
        <span className="team-card-hearts">
          <Hearts level={p.character.level} />
        </span>
      )}
      <span className="team-card-band">
        <span className="team-card-name">{p.name}</span>
        <span className="team-card-meta">
          <span className="team-card-pos ds-num">{p.position}</span>
          <span className="team-card-ovr ds-num">{p.ovr}</span>
        </span>
      </span>
    </button>
  );
}

/** One row card of the list. */
function TeamRow({
  p,
  club,
  onOpen,
  drop,
  over,
}: {
  p: RosterPlayer;
  club: RosterData['club'];
  onOpen: () => void;
  drop: object;
  over: boolean;
}) {
  const main = p.character?.main === true;
  return (
    <li className={`team-row${main ? ' main' : ''}${over ? ' drop-over' : ''}`} {...drop}>
      <button type="button" className="team-row-open" onClick={onOpen} aria-label={t('team.rowLabel', { name: p.name, pos: p.position, ovr: p.ovr })}>
        <FaceRing main={main} size={44}>
          <PlayerPicture p={{ portrait: p.portrait, art: p.art }} slot="ICON" club={club} size={40} />
        </FaceRing>
        <span className="team-row-body">
          <span className="team-row-name">{p.name}</span>
          <span className="team-row-meta">
            <span className="ds-num">
              {p.position}
              {p.jersey !== undefined && ` #${p.jersey}`}
            </span>
            <span>{t('team.age', { n: p.age })}</span>
            <ConditionIcon condition={p.condition} />
            <Gauge kind="fatigue" value={p.fatigue} />
          </span>
          {p.abilities.length > 0 && (
            <span className="team-row-abilities">
              {p.abilities.slice(0, 2).map((a) => (
                <AbilityChip key={a.id} a={a} />
              ))}
            </span>
          )}
        </span>
        <span className="team-row-ovr">
          <RankBadge rank={p.ovrRank} />
          <b className="ds-num">{p.ovr}</b>
        </span>
      </button>
    </li>
  );
}

export function Roster({
  data,
  view = 'card',
  onOpen,
  onDropMain,
}: {
  data: RosterData;
  /** The cards (the team tab opens on them) or the list. */
  view?: 'card' | 'list';
  /** Opens a player; the order shown goes along for the detail's arrows. */
  onOpen: (id: string, order: readonly string[]) => void;
  /**
   * A picture dropped on a row becomes the player's main picture once confirmed (docs/11 §4.1.1;
   * T3-14). Without it, rows take no drops.
   */
  onDropMain?: (player: string, file: File) => Promise<void>;
}) {
  const [filter, setFilter] = useState<RosterFilter>('ALL');
  const [sort, setSort] = useState<SortKey>('pos');
  const [page, setPage] = useState(0);
  const [drop, setDrop] = useState<{ p: RosterPlayer; file: File } | null>(null);
  const [overRow, setOverRow] = useState<string | null>(null);
  const [dropBusy, setDropBusy] = useState(false);
  const [dropNote, setDropNote] = useState<{ text: string; error: boolean } | null>(null);

  const rows = useMemo(() => rosterOrder(data.players, filter, view === 'list' ? sort : 'pos'), [data.players, filter, sort, view]);
  const per = view === 'card' ? CARDS_PER_PAGE : ROWS_PER_PAGE;
  const pages = Math.max(1, Math.ceil(rows.length / per));
  const at = Math.min(page, pages - 1);
  const shown = rows.slice(at * per, (at + 1) * per);
  const order = rows.map((p) => p.id);
  const open = (id: string) => onOpen(id, order);

  const rowDrop = (p: RosterPlayer) =>
    onDropMain
      ? {
          onDragOver: (e: DragEvent) => {
            e.preventDefault();
            setOverRow(p.id);
          },
          onDragLeave: () => setOverRow((x) => (x === p.id ? null : x)),
          onDrop: (e: DragEvent) => {
            e.preventDefault();
            setOverRow(null);
            const files = [...e.dataTransfer.files];
            if (files.length !== 1) {
              if (files.length > 1) setDropNote({ text: t('roster.dropMain.one'), error: true });
              return;
            }
            setDropNote(null);
            setDrop({ p, file: files[0]! });
          },
        }
      : {};
  const confirmDrop = async () => {
    if (!drop || !onDropMain) return;
    setDropBusy(true);
    try {
      await onDropMain(drop.p.id, drop.file);
      setDropNote({ text: t('roster.dropMain.done', { name: drop.p.name }), error: false });
    } catch (e) {
      setDropNote({
        text: t('visual.failed', { error: e instanceof Error ? e.message : String(e) }),
        error: true,
      });
    } finally {
      setDropBusy(false);
      setDrop(null);
    }
  };

  return (
    <section className={`roster team view-${view}`} aria-label={t('roster.heading', { n: data.players.length })}>
      <h2>{t('roster.heading', { n: data.players.length })}</h2>
      <div className="team-bar">
        <div className="ds-chips team-filters" role="group" aria-label={t('team.filter')}>
          {FILTERS.map((f) => (
            <FilterChip
              key={f}
              pressed={filter === f}
              onClick={() => {
                setFilter(f);
                setPage(0);
              }}
            >
              {tk(`team.filter.${f}`)}
            </FilterChip>
          ))}
        </div>
        {view === 'list' && (
          <Picker
            icon="sort"
            label={t('team.sort')}
            value={sort}
            options={SORTS.map((k) => ({ id: k, label: tk(`team.sort.${k}`) }))}
            onChange={(k) => {
              setSort(k);
              setPage(0);
            }}
          />
        )}
      </div>
      {view === 'list' && onDropMain && !drop && !dropNote && <p className="help drop-hint">{t('roster.dropMain.hint')}</p>}
      {dropNote && (
        <p role={dropNote.error ? 'alert' : 'status'} className={dropNote.error ? 'error' : ''}>
          {dropNote.text}
        </p>
      )}
      {drop && (
        <div className="confirm-bar" role="alertdialog" aria-label={t('roster.dropMain.ok')}>
          <span>{t('roster.dropMain.ask', { file: drop.file.name, name: drop.p.name })}</span>
          <Button variant="primary" disabled={dropBusy} onClick={() => void confirmDrop()}>
            {t('roster.dropMain.ok')}
          </Button>
          <Button disabled={dropBusy} onClick={() => setDrop(null)}>
            {t('roster.dropMain.cancel')}
          </Button>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="help">{t('team.none')}</p>
      ) : view === 'card' ? (
        <div className="team-cards">
          {shown.map((p) => (
            <TeamCard key={p.id} p={p} club={data.club} onOpen={() => open(p.id)} />
          ))}
        </div>
      ) : (
        <ul className="team-rows">
          {shown.map((p) => (
            <TeamRow key={p.id} p={p} club={data.club} onOpen={() => open(p.id)} drop={rowDrop(p)} over={overRow === p.id} />
          ))}
        </ul>
      )}
      <PageNav page={at} pages={pages} onPage={setPage} />
    </section>
  );
}
