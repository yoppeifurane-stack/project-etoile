/**
 * Picking the player of a use of points (T12-19, docs/06 §4.15): her card instead of her name — the
 * team's row card (T12-14): the face (the base picture's crop, else the generated portrait), the
 * position, the number, the name and the OVR; for the special training the chosen skill group's
 * values and the room left to the potential as a band; for coach teaching the chance; for
 * overcoming her red abilities. Chips narrow the cards by position.
 * @see docs/06_ui_ux.md §4.15, docs/02_gdd.md §10.6
 */
import { useState, type ReactNode } from 'react';
import type { ClubRef, LearningUsesData, TrainingSkill } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { PlayerPicture } from '../players/Portrait.tsx';
import { SHAPE } from '../players/parts.tsx';
import { FilterChip } from '../ui/controls.tsx';
import { FaceRing } from '../ui/game.tsx';
import { RankBadge } from '../ui/status.tsx';

const tk = (k: string, v?: Readonly<Record<string, string | number>>) => t(k as MessageKey, v);

export type PickPlayer = LearningUsesData['players'][number];

/** The position chips: the groups of the depth chart, in its order. */
export const POSITION_GROUPS = {
  QB: ['QB'],
  RB: ['RB', 'FB'],
  WR: ['WR'],
  TE: ['TE'],
  OL: ['OT', 'OG', 'C'],
  DL: ['DE', 'DT'],
  LB: ['OLB', 'ILB'],
  DB: ['CB', 'S'],
  ST: ['K', 'P'],
} as const;
export type PositionGroup = keyof typeof POSITION_GROUPS;
const GROUPS = Object.keys(POSITION_GROUPS) as PositionGroup[];

/** The group of a position (none for a position outside the table). */
export function groupOf(position: string): PositionGroup | undefined {
  return GROUPS.find((g) => (POSITION_GROUPS[g] as readonly string[]).includes(position));
}

export type RoomBand = 'MANY' | 'SOME' | 'FEW' | 'NONE';

/**
 * The room left to the potential in a band (T12-19, judgement): the mean of the group's skills'
 * room. The caps are hidden (docs/04 §1), so the card says how much is left in words, not the
 * number: none — at the cap; up to 3 — a little; up to 8 — some; more — plenty.
 */
export function roomBand(skills: readonly TrainingSkill[]): RoomBand {
  if (skills.length === 0) return 'NONE';
  const mean = skills.reduce((a, s) => a + s.room, 0) / skills.length;
  if (mean <= 0) return 'NONE';
  if (mean <= 3) return 'FEW';
  if (mean <= 8) return 'SOME';
  return 'MANY';
}

const BAND_STEPS: Readonly<Record<RoomBand, number>> = { NONE: 0, FEW: 1, SOME: 2, MANY: 3 };

/** The card's words read out: position, number, name, OVR, then what the use adds. */
function cardLabel(p: PickPlayer, more: readonly string[]): string {
  const head =
    p.jersey !== undefined
      ? t('uses.pick.card', { pos: p.position, num: p.jersey, name: p.name, ovr: p.ovr })
      : t('uses.pick.cardNoNum', { pos: p.position, name: p.name, ovr: p.ovr });
  return [head, ...more].join('、');
}

export function PlayerPick({
  players,
  value,
  onChange,
  club,
  skills,
  chance,
  reds,
}: {
  players: readonly PickPlayer[];
  value: number;
  onChange: (id: number) => void;
  club: Pick<ClubRef, 'colors'>;
  /** The special training: the chosen group's skills of a player (their values and the band). */
  skills?: (id: number) => readonly (readonly [string, TrainingSkill])[];
  /** Coach teaching: her chance (0–1). */
  chance?: (id: number) => number | undefined;
  /** Overcoming: her red abilities' names. */
  reds?: (id: number) => readonly string[];
}) {
  const [group, setGroup] = useState<PositionGroup | 'ALL'>('ALL');
  const present = GROUPS.filter((g) => players.some((p) => groupOf(p.position) === g));
  const shown = group === 'ALL' ? players : players.filter((p) => groupOf(p.position) === group);
  return (
    <div className="use-pick">
      <h3 className="use-pick-heading">{t('uses.pick.heading')}</h3>
      {present.length > 1 && (
        <div className="ds-chips use-pick-filter" role="group" aria-label={t('uses.pick.filter')}>
          <FilterChip pressed={group === 'ALL'} onClick={() => setGroup('ALL')}>
            {t('uses.pick.all')}
          </FilterChip>
          {present.map((g) => (
            <FilterChip key={g} pressed={group === g} onClick={() => setGroup(g)}>
              {tk(`uses.pick.group.${g}`)}
            </FilterChip>
          ))}
        </div>
      )}
      {shown.length === 0 ? (
        <p className="note">{t('uses.pick.none')}</p>
      ) : (
        <ul className="team-rows use-pick-rows" role="radiogroup" aria-label={t('uses.pick.heading')}>
          {shown.map((p) => {
            const own = skills?.(p.id) ?? [];
            const band = skills ? roomBand(own.map(([, s]) => s)) : undefined;
            const pct = chance?.(p.id);
            const red = reds?.(p.id) ?? [];
            const more: string[] = [
              ...own.map(([a, s]) => `${tk(`attr.${a}`)} ${s.value}`),
              ...(band ? [t('uses.pick.roomLabel', { band: tk(`uses.pick.room.${band}`) })] : []),
              ...(pct !== undefined ? [t('uses.pick.chance', { pct: Math.round(pct * 100) })] : []),
              ...(red.length ? [t('uses.pick.redLabel', { list: red.join('・') })] : []),
            ];
            const extra: ReactNode[] = [];
            if (own.length > 0)
              extra.push(
                <span key="skills" className="use-pick-skills">
                  {own.map(([a, s]) => (
                    <span key={a} className="use-pick-skill">
                      <span className="use-pick-skill-name">{tk(`attr.${a}`)}</span> <RankBadge rank={s.rank} size="sm" /> <b className="ds-num">{s.value}</b>
                    </span>
                  ))}
                </span>,
              );
            if (band)
              extra.push(
                <span key="room" className={`use-pick-room room-${band}`}>
                  {t('uses.pick.room')}
                  <span className="use-pick-meter" aria-hidden="true">
                    {[1, 2, 3].map((i) => (
                      <span key={i} className={i <= BAND_STEPS[band] ? 'on' : 'off'} />
                    ))}
                  </span>
                  <b>{tk(`uses.pick.room.${band}`)}</b>
                </span>,
              );
            if (pct !== undefined)
              extra.push(
                <span key="chance" className="use-pick-chance">
                  {t('uses.pick.chance', { pct: Math.round(pct * 100) })}
                </span>,
              );
            if (red.length > 0)
              extra.push(
                <span key="red" className="use-pick-reds">
                  {red.map((r) => (
                    <span key={r} className="ability ability-NEGATIVE">
                      {SHAPE.NEGATIVE} {r}
                    </span>
                  ))}
                </span>,
              );
            return (
              <li key={p.id} className={`team-row use-pick-row${value === p.id ? ' picked' : ''}`}>
                <button type="button" role="radio" aria-checked={value === p.id} className="team-row-open" aria-label={cardLabel(p, more)} onClick={() => onChange(p.id)}>
                  <FaceRing size={44}>
                    <PlayerPicture p={{ portrait: p.portrait, ...(p.art ? { art: p.art } : {}), ...(p.jersey !== undefined ? { jersey: p.jersey } : {}) }} slot="ICON" club={club} size={40} />
                  </FaceRing>
                  <span className="team-row-body" aria-hidden="true">
                    <span className="team-row-name">{p.name}</span>
                    <span className="team-row-meta">
                      <span className="ds-num">
                        {p.position}
                        {p.jersey !== undefined && ` #${p.jersey}`}
                      </span>
                    </span>
                    {extra}
                  </span>
                  <span className="team-row-ovr" aria-hidden="true">
                    <RankBadge rank={p.ovrRank} />
                    <b className="ds-num">{p.ovr}</b>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
