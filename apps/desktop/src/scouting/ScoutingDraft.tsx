/**
 * Scouting and the draft (T4-08, docs/06 §4.11): the scouts' targets, the prospects at each
 * information level with the user's board, and the draft day (AI picks shown one by one up to the
 * user's turn). The prospects are row cards; a scout's target is a switch and a picker (T12-16,
 * docs/06 §3.2).
 * @see docs/06_ui_ux.md §4.11, §3.2, docs/02_gdd.md §7.2–7.3
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { rosterGroup } from '@etoile/content';
import type { DraftData, ProspectView, ScoutTarget, ScoutingData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { Explain } from '../ui/Explain.tsx';
import { Tabs } from '../ui/Tabs.tsx';
import { Button, Picker, Segmented } from '../ui/controls.tsx';
import { Icon } from '../ui/icons/Icon.tsx';

export type ScoutingTab = 'scouts' | 'prospects' | 'draft';

const SHAPE: Record<string, string> = { UNCOMMON: '●', RARE: '◆', ELITE: '★', LEGENDARY: '✦' };
const TYPES = ['AUTO', 'GROUP', 'REGION', 'PLAYER'] as const;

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

/** A labelled value of a row card. */
function Item({ label, children, num = true }: { label: string; children: ReactNode; num?: boolean }) {
  return (
    <span className="mg-item">
      {label} <b className={num ? 'ds-num' : undefined}>{children}</b>
    </span>
  );
}

/** The prospects as row cards: the board rank, the name, what the scouts know, the actions. */
function ProspectList({
  rows,
  label,
  action,
}: {
  rows: readonly ProspectView[];
  label: string;
  action: (p: ProspectView) => ReactNode;
}) {
  return (
    <ul className="ds-rowcards mg-list prospects" aria-label={label}>
      {rows.map((p) => (
        <li key={p.id} className="ds-rowcard mg-row">
          {p.board !== undefined && (
            <span className="mg-board ds-num" title={t('scout.col.board')}>
              {p.board}
            </span>
          )}
          <span className="ds-rowcard-main">
            <span className="mg-row-head">
              <span className="mg-row-name">{p.name}</span>
              {p.udfa && <span className="ds-chip-static">{t('scout.udfa')}</span>}
              <span className="ds-chip-static ds-num">{p.level === 3 ? 'L3' : t('scout.levelNext', { level: p.level, next: p.toNext })}</span>
            </span>
            <span className="mg-meta">
              <span className="ds-num">{p.position}</span>
              <Item label={t('scout.col.region')} num={false}>
                {tk(`region.${p.region}`)}
              </Item>
              <span className="mg-item">{t('scout.body', { h: p.heightCm, w: p.weightKg, age: p.age })}</span>
              <Item label="OVR">{ovrText(p)}</Item>
              <Item label={t('scout.col.potential')}>{potText(p)}</Item>
              {p.physical && (
                <Item label={t('scout.col.combine')}>
                  {Object.entries(p.physical)
                    .map(([k, v]) => `${k}${v}`)
                    .join(' ')}
                </Item>
              )}
              <span className="mg-item">
                {t('scout.col.abilities')} <Slots p={p} />
              </span>
              {p.personality && (
                <Item label={t('scout.col.more')} num={false}>
                  {`${tk(`personality.${p.personality}`)}・${t('scout.growthHint', { g: tk(`growth.${p.growth}`) })}`}
                </Item>
              )}
            </span>
          </span>
          <span className="mg-actions">{action(p)}</span>
        </li>
      ))}
    </ul>
  );
}

/** The scouting and draft screen. @see docs/06 §4.11, §3.2 */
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
  const tabs = <Tabs value={tab} onChange={onTab} tabs={(['scouts', 'prospects', 'draft'] as const).map((x) => ({ id: x, label: t(`scout.tab.${x}`) }))} />;
  if (tab !== 'draft' && !scouting) return <>{tabs}<p>{t('app.loading')}</p></>;
  if (tab === 'draft' && !draft) return <>{tabs}<p>{t('app.loading')}</p></>;

  if (tab === 'scouts' && scouting) {
    const values = (type: ScoutTarget['type']) =>
      type === 'GROUP' ? scouting.groups : type === 'REGION' ? scouting.regions : type === 'PLAYER' ? scouting.prospects.map((p) => String(p.id)) : [];
    const label = (type: ScoutTarget['type'], v: string) =>
      type === 'REGION' ? tk(`region.${v}`) : type === 'PLAYER' ? (scouting.prospects.find((p) => String(p.id) === v)?.name ?? v) : v;
    return (
      <section className="mg-screen scouting-scouts" aria-label={t('scout.tab.scouts')}>
        {tabs}
        <h2>{t('scout.heading', { year: scouting.year })}</h2>
        <Explain>
          <p className="help">{t('scout.help', { sp: scouting.perScout })}</p>
        </Explain>
        <ul className="ds-rowcards mg-list" aria-label={t('scout.tab.scouts')}>
          {targets.map((s, i) => (
            <li key={s.slot} className="ds-rowcard mg-row mg-scout">
              <span className="mg-row-name">{t('scout.slot', { n: s.slot })}</span>
              <Segmented
                className="mg-scout-type"
                label={t('scout.targetOf', { n: s.slot })}
                value={s.target.type}
                options={TYPES.map((x) => ({ id: x, label: t(`scout.type.${x}`) }))}
                onChange={(type) => {
                  const next = [...targets];
                  next[i] = { slot: s.slot, target: { type, value: type === 'AUTO' ? s.target.value : (values(type)[0] ?? '') } };
                  setTargets(next);
                  setSaved(false);
                }}
              />
              {s.target.type === 'AUTO' ? (
                <span className="help">{t('scout.auto', { group: s.target.value })}</span>
              ) : (
                <Picker
                  label={t('scout.valueOf', { n: s.slot })}
                  value={s.target.value}
                  options={values(s.target.type).map((v) => ({ id: v, label: label(s.target.type, v) }))}
                  onChange={(v) => {
                    const next = [...targets];
                    next[i] = { slot: s.slot, target: { type: s.target.type, value: v } };
                    setTargets(next);
                    setSaved(false);
                  }}
                />
              )}
            </li>
          ))}
        </ul>
        <p className="mg-bar">
          <Button
            variant="primary"
            onClick={async () => {
              await onSaveScouts(targets);
              setSaved(true);
            }}
          >
            {t('scout.save')}
          </Button>
          {saved && <span role="status">{t('scout.saved')}</span>}
        </p>
      </section>
    );
  }

  if (tab === 'prospects' && scouting) {
    const rows = scouting.prospects.filter((p) => group === 'ALL' || rosterGroup(p.position) === group);
    return (
      <section className="mg-screen scouting-prospects" aria-label={t('scout.tab.prospects')}>
        {tabs}
        <h2>{t('scout.prospects', { year: scouting.year, n: scouting.prospects.length })}</h2>
        <Explain>
          <p className="help">{t('scout.levels')}</p>
        </Explain>
        <Picker
          label={t('scout.filter')}
          value={group}
          options={[{ id: 'ALL', label: t('scout.all') }, ...scouting.groups.map((g) => ({ id: g, label: g }))]}
          onChange={setGroup}
        />
        <ProspectList
          rows={rows}
          label={t('scout.tab.prospects')}
          action={(p) => (
            <>
              <Button
                variant={p.board ? 'plain' : 'secondary'}
                aria-label={t(p.board ? 'scout.unboardOf' : 'scout.boardOf', { name: p.name })}
                onClick={() => toggleBoard(p.id)}
              >
                {p.board ? t('scout.unboard') : t('scout.board')}
              </Button>
              {p.board !== undefined && (
                <>
                  <button type="button" className="mg-arrow" aria-label={t('scout.upOf', { name: p.name })} onClick={() => move(p.id, -1)}>
                    <Icon name="up" size={20} />
                  </button>
                  <button type="button" className="mg-arrow mg-down" aria-label={t('scout.downOf', { name: p.name })} onClick={() => move(p.id, 1)}>
                    <Icon name="up" size={20} />
                  </button>
                </>
              )}
            </>
          )}
        />
      </section>
    );
  }

  const d = draft!;
  const visible = shown === null ? d.picks : d.picks.filter((p, i) => !p.player || i < shown);
  return (
    <section className="mg-screen scouting-draft" aria-label={t('scout.tab.draft')}>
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
        <div className="mg-bar">
          <p role="status" className="mg-note">
            {d.userOnClock
              ? t('draft.yourPick', { round: d.clock!.round, n: d.clock!.overall })
              : t('draft.clock', { team: d.clock!.team, round: d.clock!.round, n: d.clock!.overall })}
          </p>
          {!d.userOnClock && (
            <Button
              variant="primary"
              chevron
              onClick={async () => {
                setShown(made);
                await onDraftAdvance();
              }}
            >
              {t('draft.advance')}
            </Button>
          )}
        </div>
      )}
      <div className="draft">
        <ol className="draft-picks ds-rowcards" aria-label={t('draft.picks')}>
          {visible
            .filter((p) => p.player)
            .slice(-40)
            .map((p) => (
              <li key={p.overall} className={`ds-rowcard mg-pick-line${p.team === d.user ? ' mine' : ''}`}>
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
          <ProspectList
            rows={d.available.slice(0, 60)}
            label={t('scout.tab.prospects')}
            action={(p) => (
              <Button variant="gold" aria-label={t('draft.pickOf', { name: p.name })} onClick={() => onDraftPick(p.id)}>
                {t('draft.pick')}
              </Button>
            )}
          />
        )}
      </div>
    </section>
  );
}
