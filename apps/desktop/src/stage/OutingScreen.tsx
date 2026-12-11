/**
 * Arranging an outing (docs/02 §11.9, T12-17): its own screen over the home. Whom first — the
 * team's picture cards (T12-14), with her bond's hearts and the lovers' mark, dark when she cannot go
 * today — then where, on cards with the place's picture (its gradient without one). 「戻る」 goes back
 * a step, then home. A spot whose district is not open on the Paris map (T15-06) shows a lock and
 * the words still to learn, and opens the map on its district.
 *
 * T25-01: 「出かける」 is the outing and the intimate spots in one. Once she is picked, the places come
 * under two headings — 「街」 (the outing's spots and the outside spots she asks the GM to) and 「施設」
 * (the facility's spots she asks him to, Phase 13) — each card with what it brings (topics, affinity).
 * @see docs/06_ui_ux.md §4.0 (T25-01 の4), §4.15
 */
import { useRef, useState, type CSSProperties } from 'react';
import type { SceneLocation, TimeOfDay } from '@etoile/core';
import type { ClubRef, OutingPartner, StageData, VenueView } from '../ipc/protocol.ts';
import { KEY_LAYER, choiceButtons, stepKeys, useKeyLayer } from '../a11y/keys.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { Button } from '../ui/controls.tsx';
import { Icon } from '../ui/icons/index.ts';
import { PlayerPicture } from '../players/Portrait.tsx';
import { BondBadge } from '../players/Roster.tsx';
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
        <BondBadge level={p.level} />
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
  notes,
}: {
  spot: NonNullable<StageData['outing']>['spots'][number];
  time: TimeOfDay;
  label: string;
  onGo: () => void;
  disabled: boolean;
  /** Locked on the Paris map: the words still to learn. */
  left?: number | undefined;
  /** What going brings, in words (T25-01): 「話題2」「親密度 中」. */
  notes?: readonly string[] | undefined;
}) {
  const thumb = director.provider.thumb(spot.location, time);
  const style = { background: sceneBackground({ location: spot.location as SceneLocation, time, weather: 'clear' }) } as CSSProperties;
  return (
    <button type="button" className={`outing-spot${left !== undefined ? ' locked' : ''}`} aria-label={label} title={spot.desc} disabled={disabled} onClick={onGo} style={style}>
      {thumb && <img className="outing-spot-thumb" src={thumb} alt="" draggable={false} />}
      {left !== undefined && (
        <span className="outing-spot-lock" aria-hidden="true">
          <Icon name="lock" size={11} /> {t('paris.leftShort', { n: left })}
        </span>
      )}
      <span className="outing-spot-name">
        {spot.name}
        {spot.desc && <small className="outing-spot-desc">{spot.desc}</small>}
        {notes && notes.length > 0 && <small className="outing-spot-pv">{notes.join(' · ')}</small>}
      </span>
    </button>
  );
}

export function OutingScreen({
  outing,
  club,
  time,
  busy,
  invites = [],
  facility = [],
  preview,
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
  /** The outside intimate spots (ADR-018, Phase 13): who invites the GM there, above whom he asks. */
  invites?: readonly VenueView[];
  /** The facility's intimate spots (Phase 13, T25-01): her invitations there, under 「施設」. */
  facility?: readonly VenueView[];
  /** What a spot and an intimate spot bring, in words (T25-01, the tile's `previewWords`). */
  preview?: { readonly spot: readonly string[]; readonly venue: readonly string[] } | undefined;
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
  // Phase 13: the ones who ask the GM to an intimate spot today, as cards above the team's.
  const invitesAt = (vs: readonly VenueView[]) => vs.flatMap((v) => (v.locked ? [] : v.present.filter((p) => p.invites).map((p) => ({ v, p }))));
  const asked = [...invitesAt(invites), ...invitesAt(facility)];
  const venueCard = ({ v, p }: { v: VenueView; p: { playerId: string; name: string } }, name: string) => (
    <SpotCard
      key={`${v.id}:${p.playerId}`}
      spot={{ id: v.id, name, location: v.location }}
      time={time}
      label={t('venue.goWith', { name: p.name, spot: v.name })}
      disabled={busy}
      notes={preview?.venue}
      onGo={() => onVenue?.(v.id, p.playerId)}
    />
  );
  // Once she is picked: her invitations outside (under 「街」) and at the facility (under 「施設」).
  const hers = (vs: readonly VenueView[]) => (who ? invitesAt(vs).filter((x) => x.p.playerId === who.playerId) : []);
  const closed = facility.filter((v) => v.locked === 'FACILITY');
  const fanService = facility.length > 0 && facility.every((v) => v.locked === 'FAN_SERVICE');
  return (
    <section ref={box} className="outing-screen" aria-label={title}>
      <header className="outing-top">
        <Button className="outing-back" onClick={back}>
          <Icon name="chevronLeft" size={18} /> {t('outing.back')}
        </Button>
        <h2>{title}</h2>
        <span className="outing-kind">{t('home.goOut')}</span>
      </header>
      {who ? (
        <>
          <p className="outing-who">{t('outing.with', { name: who.name })}</p>
          {onMap && (
            <Button className="outing-map-button" onClick={() => onMap()}>
              {t('paris.mapButton')}
            </Button>
          )}
          <h3 className="outing-section">{t('outing.town')}</h3>
          <div className="outing-grid outing-spots" role="group" aria-label={t('outing.town')}>
            {hers(invites).map((x) => venueCard(x, x.v.name))}
            {outing.spots.map((x) => {
              const left = locked?.get(x.id);
              return left !== undefined ? (
                <SpotCard key={x.id} spot={x} time={time} left={left} label={t('paris.lockedLabel', { spot: x.name, n: left })} disabled={busy || !onMap} onGo={() => onMap?.(x.id)} />
              ) : (
                <SpotCard key={x.id} spot={x} time={time} label={t('outing.go', { name: who.name, spot: x.name })} disabled={busy} notes={preview?.spot} onGo={() => onGo(who.playerId, x.id)} />
              );
            })}
          </div>
          {facility.length > 0 && onVenue && (
            <>
              <h3 className="outing-section">{t('outing.facility')}</h3>
              <div className="outing-grid outing-spots outing-facility" role="group" aria-label={t('outing.facility')}>
                {hers(facility).map((x) => venueCard(x, x.v.name))}
              </div>
              {fanService ? (
                <p className="muted outing-note">{t('venue.fanService')}</p>
              ) : hers(facility).length === 0 ? (
                <p className="muted outing-note">{t('outing.facilityNone', { name: who.name })}</p>
              ) : null}
              {!fanService &&
                closed.map((v) => (
                  <p key={v.id} className="muted outing-note venue-locked">
                    <Icon name="lock" size={16} /> {t('venue.needLevel', { spot: v.name, level: v.facilityLevel ?? 0 })}
                  </p>
                ))}
            </>
          )}
        </>
      ) : (
        <>
          {asked.length > 0 && onVenue && (
            <div className="outing-invites" role="group" aria-label={t('venue.heading')}>
              {asked.map((x) => venueCard(x, t('venue.invites', { name: x.p.name, spot: x.v.name })))}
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
