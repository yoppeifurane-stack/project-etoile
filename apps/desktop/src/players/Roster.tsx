/**
 * The roster (docs/06 §4.2): a table with filters (position, unit), sorting by any column and
 * column sets (card, ratings, contract, status). Contracts come with Phase 4, the season stats
 * and visual-setup sets with Phase 4 and T3-13. A row opens the player detail.
 * @see docs/06_ui_ux.md §4.2
 */
import { Term } from '../help/Term.tsx';
import { useMemo, useState, type DragEvent } from 'react';
import type { RosterData, RosterPlayer } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { AbilityChip, RankBadge, Stars, tk } from './parts.tsx';
import { ConditionIcon, Gauge } from '../ui/status.tsx';
import { PlayerPicture } from './Portrait.tsx';

const UNITS = {
  OFFENSE: ['QB', 'RB', 'FB', 'WR', 'TE', 'OT', 'OG', 'C'],
  DEFENSE: ['DE', 'DT', 'OLB', 'ILB', 'CB', 'S'],
  SPECIAL: ['K', 'P'],
} as const;
const POSITION_ORDER: readonly string[] = [...UNITS.OFFENSE, ...UNITS.DEFENSE, ...UNITS.SPECIAL];
const CONDITION_ORDER = ['AWFUL', 'POOR', 'NORMAL', 'GOOD', 'GREAT'];

type View = 'card' | 'ratings' | 'contract' | 'status';
type SortKey =
  'no' | 'name' | 'pos' | 'age' | 'ovr' | 'condition' | 'fatigue' | 'morale' | 'scheme';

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

export function Roster({
  data,
  onOpen,
  onDropMain,
}: {
  data: RosterData;
  onOpen: (id: string) => void;
  /**
   * A picture dropped on a row becomes the player's main picture once confirmed (docs/11 §4.1.1;
   * T3-14). Without it, rows take no drops.
   */
  onDropMain?: (player: string, file: File) => Promise<void>;
}) {
  const [view, setView] = useState<View>('card');
  const [drop, setDrop] = useState<{ p: RosterPlayer; file: File } | null>(null);
  const [overRow, setOverRow] = useState<string | null>(null);
  const [dropBusy, setDropBusy] = useState(false);
  const [dropNote, setDropNote] = useState<{ text: string; error: boolean } | null>(null);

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
  const [pos, setPos] = useState('ALL');
  const [unit, setUnit] = useState<'ALL' | keyof typeof UNITS>('ALL');
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'pos', desc: false });

  const positions = POSITION_ORDER.filter((x) => data.players.some((p) => p.position === x));
  const rows = useMemo(() => {
    const list = data.players.filter(
      (p) =>
        (pos === 'ALL' || p.position === pos) &&
        (unit === 'ALL' || (UNITS[unit] as readonly string[]).includes(p.position)),
    );
    return [...list].sort((a, b) => {
      const [x, y] = [value(a, sort.key), value(b, sort.key)];
      const d = x < y ? -1 : x > y ? 1 : 0;
      // Ties: position, then OVR (best first), then id.
      return (
        (sort.desc ? -d : d) ||
        POSITION_ORDER.indexOf(a.position) - POSITION_ORDER.indexOf(b.position) ||
        b.ovr - a.ovr ||
        (a.id < b.id ? -1 : 1)
      );
    });
  }, [data.players, pos, unit, sort]);

  const head = (key: SortKey, label: string, className?: string) => (
    <th className={className} aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
      <button
        type="button"
        className="sort"
        onClick={() =>
          setSort((s) => ({
            key,
            desc: s.key === key ? !s.desc : key === 'ovr' || key === 'scheme',
          }))
        }
      >
        {label}
        {sort.key === key ? (sort.desc ? ' ▼' : ' ▲') : ''}
      </button>
    </th>
  );

  return (
    <section className={`roster view-${view}`} aria-label={t('roster.heading', { n: data.players.length })}>
      <h2>{t('roster.heading', { n: data.players.length })}</h2>
      <div className="toolbar">
        <div role="tablist" className="tabs">
          {(['card', 'ratings', 'contract', 'status'] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
            >
              {tk(`roster.view.${v}`)}
            </button>
          ))}
        </div>
        {/* On a portrait screen the filters sit side by side, their names left to the select's label (T11-08). */}
        <label className="roster-filter">
          <span className="filter-name">{t('roster.filterPos')}</span>{' '}
          <select value={pos} aria-label={t('roster.filterPos')} onChange={(e) => setPos(e.target.value)}>
            <option value="ALL">{t('pos.ALL')}</option>
            {positions.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </label>
        <label className="roster-filter">
          <span className="filter-name">{t('roster.filterUnit')}</span>{' '}
          <select value={unit} aria-label={t('roster.filterUnit')} onChange={(e) => setUnit(e.target.value as typeof unit)}>
            <option value="ALL">{t('unit.ALL')}</option>
            {(Object.keys(UNITS) as (keyof typeof UNITS)[]).map((u) => (
              <option key={u} value={u}>
                {tk(`unit.${u}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {view === 'contract' && <p className="help">{t('roster.contractLater')}</p>}
      {onDropMain && !drop && !dropNote && <p className="help drop-hint">{t('roster.dropMain.hint')}</p>}
      {dropNote && (
        <p role={dropNote.error ? 'alert' : 'status'} className={dropNote.error ? 'error' : ''}>
          {dropNote.text}
        </p>
      )}
      {drop && (
        <div className="confirm-bar" role="alertdialog" aria-label={t('roster.dropMain.ok')}>
          <span>{t('roster.dropMain.ask', { file: drop.file.name, name: drop.p.name })}</span>
          <button type="button" disabled={dropBusy} onClick={() => void confirmDrop()}>
            {t('roster.dropMain.ok')}
          </button>
          <button type="button" disabled={dropBusy} onClick={() => setDrop(null)}>
            {t('roster.dropMain.cancel')}
          </button>
        </div>
      )}
      <div className="table-wrap">
        <table className="roster-table">
          <thead>
            <tr>
              {head('no', t('roster.col.no'), 'col-minor')}
              {head('name', t('roster.col.name'))}
              {head('pos', t('roster.col.pos'), 'col-pos')}
              {head('age', t('roster.col.age'), 'col-minor')}
              {head('ovr', t('roster.col.ovr'))}
              {view === 'card' && (
                <>
                  <th>{t('roster.col.style')}</th>
                  <th>{t('roster.col.abilities')}</th>
                  {head('scheme', t('roster.col.scheme'))}
                </>
              )}
              {view === 'ratings' && <th>{t('roster.col.stats')}</th>}
              {view === 'contract' && (
                <>
                  <th>{t('roster.col.salary')}</th>
                  <th>{t('roster.col.years')}</th>
                </>
              )}
              {view === 'status' && (
                <>
                  {head('condition', t('roster.col.condition'))}
                  {head('fatigue', t('roster.col.fatigue'))}
                  {head('morale', t('roster.col.morale'))}
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr
                key={p.id}
                onClick={() => onOpen(p.id)}
                className={`clickable ${overRow === p.id ? 'drop-over' : ''}`}
                {...rowDrop(p)}
              >
                <td className="col-minor">{p.jersey ?? ''}</td>
                <td>
                  <span className="name-cell">
                    <PlayerPicture
                      p={{ portrait: p.portrait, art: p.art }}
                      slot="ICON"
                      club={data.club}
                      size={28}
                    />
                    <button
                      type="button"
                      className="link"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(p.id);
                      }}
                    >
                      {p.name}
                    </button>
                  </span>
                </td>
                <td className="col-pos">
                  <Term>{p.position}</Term>
                </td>
                <td className="col-minor">{p.age}</td>
                <td>
                  {p.ovr} <Stars n={p.stars} />
                </td>
                {view === 'card' && (
                  <>
                    <td>{p.archetype}</td>
                    <td className="chips">
                      {p.abilities.map((a) => (
                        <AbilityChip key={a.id} a={a} />
                      ))}
                    </td>
                    <td>{p.schemeFit?.fit ?? t('player.none')}</td>
                  </>
                )}
                {view === 'ratings' && (
                  <td className="chips">
                    {p.stats.map((s) => (
                      <span key={s.key} className="stat">
                        {s.ja} <RankBadge rank={s.rank} /> {s.value}
                      </span>
                    ))}
                  </td>
                )}
                {view === 'contract' && (
                  <>
                    <td>{t('player.none')}</td>
                    <td>{t('player.none')}</td>
                  </>
                )}
                {view === 'status' && (
                  <>
                    <td>
                      <ConditionIcon condition={p.condition} />
                    </td>
                    <td>
                      <Gauge kind="fatigue" value={p.fatigue} />
                    </td>
                    <td>
                      <Gauge kind="morale" value={p.morale} />
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
