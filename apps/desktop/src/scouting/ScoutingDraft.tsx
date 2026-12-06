/**
 * Scouting and the draft (T4-08, docs/06 §4.11): the scouts' targets, the prospects at each
 * information level with the user's board, and the draft day (AI picks shown one by one up to the
 * user's turn).
 * @see docs/06_ui_ux.md §4.11, docs/02_gdd.md §7.2–7.3
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { rosterGroup } from '@etoile/content';
import type { DraftData, ProspectView, ScoutTarget, ScoutingData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { Explain } from '../ui/Explain.tsx';

export type ScoutingTab = 'scouts' | 'prospects' | 'draft';

const SHAPE: Record<string, string> = { UNCOMMON: '●', RARE: '◆', ELITE: '★', LEGENDARY: '✦' };

function Slots({ p }: { p: ProspectView }) {
  if (!p.abilities) return <span className="help">{t('scout.unknown')}</span>;
  if (p.abilities.length === 0) return <span>{t('scout.noAbilities')}</span>;
  return (
    <span>
      {p.abilities.map((a, i) =>
        a.name ? (
          <span key={i} className={`ability ${a.category === 'NEGATIVE' ? 'negative' : ''}`} title={tk(`rarity.${a.category === 'NEGATIVE' ? 'NEGATIVE' : a.rarity}`)}>
            {a.category === 'NEGATIVE' ? '▼' : (SHAPE[a.rarity ?? ''] ?? '●')} {a.name}{' '}
          </span>
        ) : (
          <span key={i} title={a.rarity ? tk(`rarity.${a.category === 'NEGATIVE' ? 'NEGATIVE' : a.rarity}`) : t('scout.unknown')}>
            {a.rarity ? (a.category === 'NEGATIVE' ? '▼' : (SHAPE[a.rarity] ?? '●')) : '？'}{' '}
          </span>
        ),
      )}
    </span>
  );
}

const ovrText = (p: ProspectView) => (p.ovr ? t('scout.range', { lo: p.ovr[0], hi: p.ovr[1] }) : '？');
const potText = (p: ProspectView) => (p.potential ? (p.potential[0] === p.potential[1] ? p.potential[0] : `${p.potential[0]}〜${p.potential[1]}`) : '？');

function ProspectTable({
  rows,
  action,
}: {
  rows: readonly ProspectView[];
  action: (p: ProspectView) => ReactNode;
}) {
  return (
    <table className="roster prospects">
      <thead>
        <tr>
          <th>{t('scout.col.board')}</th>
          <th>{t('practice.col.name')}</th>
          <th>{t('practice.col.pos')}</th>
          <th>{t('scout.col.region')}</th>
          <th>{t('scout.col.body')}</th>
          <th>{t('scout.col.level')}</th>
          <th>OVR</th>
          <th>{t('scout.col.potential')}</th>
          <th>{t('scout.col.combine')}</th>
          <th>{t('scout.col.abilities')}</th>
          <th>{t('scout.col.more')}</th>
          <th>{t('contracts.col.action')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => (
          <tr key={p.id}>
            <td>{p.board ?? ''}</td>
            <td>
              {p.name}
              {p.udfa && <span className="help"> {t('scout.udfa')}</span>}
            </td>
            <td>{p.position}</td>
            <td>{tk(`region.${p.region}`)}</td>
            <td>{t('scout.body', { h: p.heightCm, w: p.weightKg, age: p.age })}</td>
            <td>{p.level === 3 ? 'L3' : t('scout.levelNext', { level: p.level, next: p.toNext })}</td>
            <td>{ovrText(p)}</td>
            <td>{potText(p)}</td>
            <td>{p.physical ? Object.entries(p.physical).map(([k, v]) => `${k}${v}`).join(' ') : ''}</td>
            <td>
              <Slots p={p} />
            </td>
            <td>
              {p.personality ? `${tk(`personality.${p.personality}`)}・${t('scout.growthHint', { g: tk(`growth.${p.growth}`) })}` : ''}
            </td>
            <td>{action(p)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ScoutingDraft({
  tab,
  onTab,
  scouting,
  draft,
  onSaveScouts,
  onSaveBoard,
  onDraftAdvance,
  onDraftPick,
}: {
  tab: ScoutingTab;
  onTab: (tab: ScoutingTab) => void;
  scouting: ScoutingData | null;
  draft: DraftData | null;
  onSaveScouts: (scouts: readonly { slot: number; target: ScoutTarget }[]) => Promise<void>;
  onSaveBoard: (players: readonly number[]) => Promise<void>;
  onDraftAdvance: () => Promise<number>;
  onDraftPick: (player: number) => Promise<void>;
}) {
  const [targets, setTargets] = useState<{ slot: number; target: ScoutTarget }[]>([]);
  const [group, setGroup] = useState('ALL');
  const [saved, setSaved] = useState(false);
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (scouting) setTargets(scouting.scouts.map((s) => ({ ...s })));
  }, [scouting]);
  const made = draft?.picks.filter((p) => p.player).length ?? 0;
  // New AI picks appear one by one.
  useEffect(() => {
    if (shown === null || shown >= made) return;
    const id = setTimeout(() => setShown(shown + 1), 120);
    return () => clearTimeout(id);
  }, [shown, made]);
  const board = useMemo(
    () => (scouting?.prospects ?? []).filter((p) => p.board !== undefined).sort((a, b) => a.board! - b.board!).map((p) => p.id),
    [scouting],
  );
  const toggleBoard = (id: number) => onSaveBoard(board.includes(id) ? board.filter((x) => x !== id) : [...board, id]);
  const move = (id: number, d: -1 | 1) => {
    const i = board.indexOf(id);
    const j = i + d;
    if (i < 0 || j < 0 || j >= board.length) return;
    const b = [...board];
    [b[i], b[j]] = [b[j]!, b[i]!];
    return onSaveBoard(b);
  };
  const tabs = (
    <div role="tablist" className="tabs">
      {(['scouts', 'prospects', 'draft'] as const).map((x) => (
        <button key={x} type="button" role="tab" aria-selected={x === tab} onClick={() => onTab(x)}>
          {t(`scout.tab.${x}`)}
        </button>
      ))}
    </div>
  );
  if (tab !== 'draft' && !scouting) return <>{tabs}<p>{t('app.loading')}</p></>;
  if (tab === 'draft' && !draft) return <>{tabs}<p>{t('app.loading')}</p></>;

  if (tab === 'scouts' && scouting) {
    const values = (type: ScoutTarget['type']) =>
      type === 'GROUP' ? scouting.groups : type === 'REGION' ? scouting.regions : type === 'PLAYER' ? scouting.prospects.map((p) => String(p.id)) : [];
    const label = (type: ScoutTarget['type'], v: string) =>
      type === 'REGION' ? tk(`region.${v}`) : type === 'PLAYER' ? (scouting.prospects.find((p) => String(p.id) === v)?.name ?? v) : v;
    return (
      <section aria-label={t('scout.tab.scouts')}>
        {tabs}
        <h2>{t('scout.heading', { year: scouting.year })}</h2>
        <Explain>
          <p className="help">{t('scout.help', { sp: scouting.perScout })}</p>
        </Explain>
        {targets.map((s, i) => (
          <fieldset key={s.slot}>
            <legend>{t('scout.slot', { n: s.slot })}</legend>
            <label>
              {t('scout.target')}{' '}
              <select
                aria-label={t('scout.targetOf', { n: s.slot })}
                value={s.target.type}
                onChange={(e) => {
                  const type = e.target.value as ScoutTarget['type'];
                  const next = [...targets];
                  next[i] = { slot: s.slot, target: { type, value: type === 'AUTO' ? s.target.value : (values(type)[0] ?? '') } };
                  setTargets(next);
                  setSaved(false);
                }}
              >
                {(['AUTO', 'GROUP', 'REGION', 'PLAYER'] as const).map((x) => (
                  <option key={x} value={x}>
                    {t(`scout.type.${x}`)}
                  </option>
                ))}
              </select>
            </label>{' '}
            {s.target.type === 'AUTO' ? (
              <span className="help">{t('scout.auto', { group: s.target.value })}</span>
            ) : (
              <select
                aria-label={t('scout.valueOf', { n: s.slot })}
                value={s.target.value}
                onChange={(e) => {
                  const next = [...targets];
                  next[i] = { slot: s.slot, target: { type: s.target.type, value: e.target.value } };
                  setTargets(next);
                  setSaved(false);
                }}
              >
                {values(s.target.type).map((v) => (
                  <option key={v} value={v}>
                    {label(s.target.type, v)}
                  </option>
                ))}
              </select>
            )}
          </fieldset>
        ))}
        <button
          type="button"
          onClick={async () => {
            await onSaveScouts(targets);
            setSaved(true);
          }}
        >
          {t('scout.save')}
        </button>
        {saved && <p role="status">{t('scout.saved')}</p>}
      </section>
    );
  }

  if (tab === 'prospects' && scouting) {
    const rows = scouting.prospects.filter((p) => group === 'ALL' || rosterGroup(p.position) === group);
    return (
      <section aria-label={t('scout.tab.prospects')}>
        {tabs}
        <h2>{t('scout.prospects', { year: scouting.year, n: scouting.prospects.length })}</h2>
        <Explain>
          <p className="help">{t('scout.levels')}</p>
        </Explain>
        <label>
          {t('scout.filter')}{' '}
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="ALL">{t('scout.all')}</option>
            {scouting.groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>
        <ProspectTable
          rows={rows}
          action={(p) => (
            <span>
              <button type="button" aria-label={t(p.board ? 'scout.unboardOf' : 'scout.boardOf', { name: p.name })} onClick={() => toggleBoard(p.id)}>
                {p.board ? t('scout.unboard') : t('scout.board')}
              </button>
              {p.board !== undefined && (
                <>
                  {' '}
                  <button type="button" aria-label={t('scout.upOf', { name: p.name })} onClick={() => move(p.id, -1)}>
                    ↑
                  </button>
                  <button type="button" aria-label={t('scout.downOf', { name: p.name })} onClick={() => move(p.id, 1)}>
                    ↓
                  </button>
                </>
              )}
            </span>
          )}
        />
      </section>
    );
  }

  const d = draft!;
  const visible = shown === null ? d.picks : d.picks.filter((p, i) => !p.player || i < shown);
  return (
    <section aria-label={t('scout.tab.draft')}>
      {tabs}
      <h2>{t('draft.heading', { year: d.year })}</h2>
      {!d.live ? (
        <>
          <p className="help">{t('draft.notYet')}</p>
          <p>{t('draft.mine', { picks: d.mine.map((k) => t('draft.round', { n: k.round })).join(t('list.sep')) })}</p>
        </>
      ) : d.done ? (
        <p>{t('draft.done')}</p>
      ) : (
        <>
          <p role="status">
            {d.userOnClock
              ? t('draft.yourPick', { round: d.clock!.round, n: d.clock!.overall })
              : t('draft.clock', { team: d.clock!.team, round: d.clock!.round, n: d.clock!.overall })}
          </p>
          {!d.userOnClock && (
            <button
              type="button"
              onClick={async () => {
                setShown(made);
                await onDraftAdvance();
              }}
            >
              {t('draft.advance')}
            </button>
          )}
        </>
      )}
      <div className="draft">
        <ol className="draft-picks" aria-label={t('draft.picks')}>
          {visible
            .filter((p) => p.player)
            .slice(-40)
            .map((p) => (
              <li key={p.overall} className={p.team === d.user ? 'mine' : ''}>
                {t('draft.pickLine', {
                  n: p.overall,
                  round: p.round,
                  team: p.team,
                  name: p.player!.name,
                  pos: p.player!.position,
                  from: p.original === p.team ? '' : t('trade.pickFrom', { team: p.original }),
                })}
              </li>
            ))}
        </ol>
        {d.live && d.userOnClock && (
          <ProspectTable
            rows={d.available.slice(0, 60)}
            action={(p) => (
              <button type="button" aria-label={t('draft.pickOf', { name: p.name })} onClick={() => onDraftPick(p.id)}>
                {t('draft.pick')}
              </button>
            )}
          />
        )}
      </div>
    </section>
  );
}

