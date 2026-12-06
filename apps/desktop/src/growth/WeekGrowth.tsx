/**
 * 「今週の成長」 (ADR-015, T10-08): after the week, who rose — each player's face, the OVR, the
 * biggest rise in full (the value from → to, the rank's change, an UP!) and the next as small chips;
 * the biggest rise first, at most MAX_PLAYERS players (the rest counted); a mark where the
 * special training (learning points) went in. The rows come in one after another: a tap shows
 * them all at once, the next tap (or ✕, Esc) closes. Paged on a portrait screen when long.
 * Reduced motion: all at once, the UP! as text. Also 「今日の練習の成果」 after a practice day (T12-05,
 * `day`): the same rows with that day's rises. On the shared parts of the design rules (T12-16,
 * docs/06 §3.2): the face in its ring, row cards, the UP! stamp, the main button.
 * @see docs/06_ui_ux.md §4.0, §3.1, §3.2
 */
import { useEffect, useState } from 'react';
import type { AttrUp, ClubRef, GrowthUp } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { Delta, RankBadge } from '../ui/status.tsx';
import { Button } from '../ui/controls.tsx';
import { FaceRing, UpStamp } from '../ui/game.tsx';
import { Icon, attrIcon } from '../ui/icons/index.ts';
import { PlayerPicture } from '../players/Portrait.tsx';

/** The time between two rows coming in (ms). */
export const ROW_MS = 260;
/** The players listed (the biggest rises; a player the special training went into always). */
export const MAX_PLAYERS = 10;
/** The attributes a row names in full (the rest as small chips). */
const FULL = 1;
/** The small chips after it. */
const CHIPS = 4;

const reduced = () =>
  (typeof document !== 'undefined' && document.documentElement.dataset['motion'] === 'reduce') ||
  (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

/** The players listed: the first MAX_PLAYERS, and any later one the special training went into (the order kept). */
export function pickGrowth(ups: readonly GrowthUp[]): GrowthUp[] {
  return ups.filter((u, i) => i < MAX_PLAYERS || u.ups.some((a) => a.trained));
}

function Ranks({ a }: { a: AttrUp }) {
  return (
    <>
      {a.fromRank !== a.toRank && (
        <>
          <RankBadge rank={a.fromRank} />
          <span className="growth-arrow" aria-hidden="true">
            →
          </span>
        </>
      )}
      <RankBadge rank={a.toRank} />
    </>
  );
}

function Trained() {
  return (
    <span className="growth-trained" title={t('growth.trainedHelp')}>
      <Icon name="person" size={12} /> {t('growth.trained')}
    </span>
  );
}

/** @see docs/06_ui_ux.md §4.0 */
export function WeekGrowth({
  ups,
  club,
  onClose,
  day = false,
}: {
  ups: readonly GrowthUp[];
  club: Pick<ClubRef, 'colors'>;
  onClose: () => void;
  /** A practice day's results (T12-05) rather than the week's. */
  day?: boolean;
}) {
  const list = pickGrowth(ups);
  const [shown, setShown] = useState(() => (reduced() ? list.length : 0));
  const all = shown >= list.length;
  useEffect(() => {
    if (all) return;
    const id = setTimeout(() => setShown((n) => n + 1), ROW_MS);
    return () => clearTimeout(id);
  }, [shown, all]);
  const tap = () => (all ? onClose() : setShown(list.length));
  const rest = ups.length - list.length;
  return (
    <Sheet
      title={t(day ? 'growth.dayHeading' : 'growth.heading', { n: ups.length })}
      onClose={onClose}
      className={`week-growth${day ? ' day-growth' : ''}`}
      footer={
        <Button variant="primary" big className="main-action" onClick={tap}>
          {all ? t('growth.close') : t('growth.skip')}
        </Button>
      }
    >
      <ol className="growth-list ds-rowcards" onClick={tap}>
        {list.slice(0, shown).map((u) => {
          const top = u.ups.slice(0, FULL);
          const chips = u.ups.slice(FULL, FULL + CHIPS);
          const more = u.ups.length - top.length - chips.length;
          return (
            <li key={u.playerId} className={`ds-rowcard growth-row rank-${top[0]?.toRank ?? 'G'}`}>
              <FaceRing size={44}>
                <PlayerPicture p={u} slot="ICON" club={club} size={40} label={u.name} />
              </FaceRing>
              <span className="growth-body">
                <span className="growth-who">
                  <span className="growth-name">{u.name}</span>
                  <span className="growth-pos">
                    {u.position}{' '}
                    <span className="growth-ovr ds-num">
                      {t('growth.ovr')} {u.ovrFrom}→{u.ovrTo}
                    </span>
                  </span>
                </span>
                {top.map((a) => (
                  <span key={a.key} className="growth-stat">
                    <span className="growth-stat-name">
                      <Icon name={attrIcon(a.key)} size={16} /> {t(`attr.${a.key}` as MessageKey)}
                      {a.trained && <Trained />}
                    </span>
                    <span className="growth-values">
                      <Ranks a={a} />
                      <span className="growth-from ds-num">{a.from}</span>
                      <span className="growth-arrow" aria-label={t('growth.to')}>
                        →
                      </span>
                      <span className="growth-to ds-num">{a.to}</span>
                      <Delta n={a.to - a.from} />
                    </span>
                  </span>
                ))}
                {chips.length > 0 && (
                  <span className="growth-chips">
                    {chips.map((a) => (
                      <span
                        key={a.key}
                        className={`growth-chip${a.trained ? ' trained' : ''}`}
                        title={t(`attr.${a.key}` as MessageKey)}
                        aria-label={`${t(`attr.${a.key}` as MessageKey)} ${a.from}→${a.to}`}
                      >
                        <Icon name={attrIcon(a.key)} size={14} />
                        {a.fromRank !== a.toRank && <RankBadge rank={a.toRank} />}
                        <span aria-hidden="true">+{a.to - a.from}</span>
                      </span>
                    ))}
                    {more > 0 && (
                      <span className="growth-more">{t('growth.moreAttrs', { n: more })}</span>
                    )}
                  </span>
                )}
              </span>
              <span className="growth-up" aria-hidden="true">
                <UpStamp sound />
              </span>
            </li>
          );
        })}
        {all && rest > 0 && <li className="growth-rest">{t('growth.morePlayers', { n: rest })}</li>}
      </ol>
    </Sheet>
  );
}
