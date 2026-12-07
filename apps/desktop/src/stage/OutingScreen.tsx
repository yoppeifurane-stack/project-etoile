/**
 * Arranging an outing (docs/02 §11.9, T12-17): its own screen over the home. Whom first — the
 * team's picture cards (T12-14), with her bond's hearts and the lovers' mark, dark when she cannot go
 * today — then where, on cards with the place's picture (its gradient without one). 「戻る」 goes back
 * a step, then home. A spot whose district is not open on the Paris map (T15-06) shows a lock and
 * the words still to learn, and opens the map on its district.
 * @see docs/06_ui_ux.md §4.0, §4.15
 */
import { useRef, useState, type CSSProperties } from 'react';
import type { SceneLocation, TimeOfDay } from '@etoile/core';
import type { ClubRef, OutingPartner, StageData, VenueView } from '../ipc/protocol.ts';
import { KEY_LAYER, choiceButtons, stepKeys, useKeyLayer } from '../a11y/keys.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { Button } from '../ui/controls.tsx';
import { Icon } from '../ui/icons/index.ts';
import { PlayerPicture } from '../players/Portrait.tsx';
import { Hearts } from '../players/Roster.tsx';
import { director } from '../scene/director.ts';
import { sceneBackground } from './background.ts';

/** The card's words read out: her name, position, bond, the lovers' mark, why she cannot go. */
export function partnerLabel(p: OutingPartner): string {
  const parts = [p.name, p.position, t('outing.level', { level: p.level })];
  if (p.dating) parts.push(t('outing.lover'));
  if (p.away) parts.push(t(`outing.away.${p.away}` as MessageKey));
  return parts.join('・');
}

function PartnerCard({ p, club, onPick }: { p: OutingPartner; club: Pick<ClubRef, 'colors'>; onPick: () => void }) {
  return (
    <button
      type="button"
      className={`team-card outing-card${p.unique ? ' main' : ''}${p.away ? ' away' : ''}`}
      aria-label={partnerLabel(p)}
      disabled={Boolean(p.away)}
      onClick={onPick}
    >
      <span className="team-card-picture" aria-hidden="true">
        <PlayerPicture p={{ portrait: p.portrait, ...(p.art ? { art: p.art } : {}), ...(p.jersey !== undefined ? { jersey: p.jersey } : {}) }} slot="CARD" club={club} size={150} />
      </span>
      <span className="team-card-hearts" aria-hidden="true">
        <Hearts level={p.level} />
      </span>
      {p.dating && (
        <span className="outing-lover" aria-hidden="true">
          <Icon name="heart" size={12} /> {t('outing.lover')}
        </span>
      )}
      {p.away && (
        <span className="outing-away" aria-hidden="true">
          {t(`outing.away.${p.away}` as MessageKey)}
        </span>
      )}
      <span className="team-card-band" aria-hidden="true">
        <span className="team-card-name">{p.name}</span>
        <span className="team-card-meta">
          <span className="team-card-pos ds-num">{p.position}</span>
          <span className="outing-level ds-num">{t('outing.level', { level: p.level })}</span>
        </span>
      </span>
    </button>
  );
}

function SpotCard({
  spot,
  time,
  label,
  onGo,
  disabled,
  left,
}: {
  spot: NonNullable<StageData['outing']>['spots'][number];
  time: TimeOfDay;
  label: string;
  onGo: () => void;
  disabled: boolean;
  /** Locked on the Paris map: the words still to learn. */
  left?: number | undefined;
}) {
  const thumb = director.provider.thumb(spot.location, time);
  const style = { background: sceneBackground({ location: spot.location as SceneLocation, time, weather: 'clear' }) } as CSSProperties;
  return (
    <button type="button" className={`outing-spot${left !== undefined ? ' locked' : ''}`} aria-label={label} title={spot.desc} disabled={disabled} onClick={onGo} style={style}>
      {thumb && <img className="outing-spot-thumb" src={thumb} alt="" draggable={false} />}
      {left !== undefined && (
        <span className="outing-spot-lock" aria-hidden="true">
          <Icon name="lock" size={12} /> {t('paris.left', { n: left })}
        </span>
      )}
      <span className="outing-spot-name">
        {spot.name}
        {spot.desc && <small className="outing-spot-desc">{spot.desc}</small>}
      </span>
    </button>
  );
}

export function OutingScreen({
  outing,
  club,
  time,
  busy,
  romance,
  invites = [],
  onGo,
  onVenue,
  onClose,
  locked,
  onMap,
}: {
  outing: NonNullable<StageData['outing']>;
  club: Pick<ClubRef, 'colors'>;
  time: TimeOfDay;
  busy: boolean;
  /** 0: an outing as friends (the command's name). */
  romance: number;
  /** The outside intimate spots (ADR-018, Phase 13): who invites the GM there, above whom he asks. */
  invites?: readonly VenueView[];
  onGo: (partner: string, spot: string) => void;
  onVenue?: (venue: string, partner: string) => void;
  onClose: () => void;
  /** The spots not open on the Paris map (T15-06) and the words each still needs; none: all open. */
  locked?: ReadonlyMap<string, number> | undefined;
  /** Opens the Paris map (on a district). */
  onMap?: ((spot?: string) => void) | undefined;
}) {
  const [partner, setPartner] = useState<string | undefined>(undefined);
  const who = outing.partners.find((p) => p.playerId === partner);
  const back = () => (who ? setPartner(undefined) : onClose());
  // The numbers or ↑↓ pick; Esc goes back (T9-07).
  const box = useRef<HTMLElement>(null);
  useKeyLayer(KEY_LAYER.dialogue, (e) => {
    if (e.key === 'Escape') {
      back();
      return 'taken';
    }
    return stepKeys(e, box.current, { choices: choiceButtons(box.current?.querySelector('.outing-grid') as HTMLElement | null) });
  });
  // T12-18: every card; the screen scrolls (no pages).
  const shown = outing.partners;
  const title = t(who ? 'outing.where' : 'outing.heading');
  // Phase 13: the ones who ask the GM to an outside spot today, as cards above the team's.
  const asked = invites.flatMap((v) => (v.locked ? [] : v.present.filter((p) => p.invites).map((p) => ({ v, p }))));
  return (
    <section ref={box} className="outing-screen" aria-label={title}>
      <header className="outing-top">
        <Button className="outing-back" onClick={back}>
          <Icon name="chevronLeft" size={18} /> {t('outing.back')}
        </Button>
        <h2>{title}</h2>
        <span className="outing-kind">{t(romance === 0 ? 'day.action.OUTING_FRIEND' : 'day.action.OUTING')}</span>
      </header>
      {who ? (
        <>
          <p className="outing-who">{t('outing.with', { name: who.name })}</p>
          {onMap && (
            <Button className="outing-map-button" onClick={() => onMap()}>
              {t('paris.mapButton')}
            </Button>
          )}
          <div className="outing-grid outing-spots">
            {outing.spots.map((x) => {
              const left = locked?.get(x.id);
              return left !== undefined ? (
                <SpotCard key={x.id} spot={x} time={time} left={left} label={t('paris.lockedLabel', { spot: x.name, n: left })} disabled={busy || !onMap} onGo={() => onMap?.(x.id)} />
              ) : (
                <SpotCard key={x.id} spot={x} time={time} label={t('outing.go', { name: who.name, spot: x.name })} disabled={busy} onGo={() => onGo(who.playerId, x.id)} />
              );
            })}
          </div>
        </>
      ) : (
        <>
          {asked.length > 0 && onVenue && (
            <div className="outing-invites" role="group" aria-label={t('venue.heading')}>
              {asked.map(({ v, p }) => (
                <SpotCard
                  key={`${v.id}:${p.playerId}`}
                  spot={{ id: v.id, name: t('venue.invites', { name: p.name, spot: v.name }), location: v.location }}
                  time={time}
                  label={t('venue.goWith', { name: p.name, spot: v.name })}
                  disabled={busy}
                  onGo={() => onVenue(v.id, p.playerId)}
                />
              ))}
            </div>
          )}
          <div className="team-cards outing-grid">
            {shown.map((p) => (
              <PartnerCard key={p.playerId} p={p} club={club} onPick={() => setPartner(p.playerId)} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
