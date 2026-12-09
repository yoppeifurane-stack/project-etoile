/**
 * Collab tickets on the learning screen (ADR-016, docs/02 §10.11, docs/06 §4.15, T12-08): the
 * tickets held and the bar to the next one; a ticket opens three face-down cards that turn over
 * (R, SR, SSR — looks only), one is chosen and becomes a request. Reduced motion: no turning.
 * @see docs/02_gdd.md §10.11, docs/06_ui_ux.md §4.15
 */
import { createPortal } from 'react-dom';
import { useEffect, useState } from 'react';
import type { CollabCard, CollabCards } from '../worker/collab.ts';
import type { CollabView, LearningApi } from './api.ts';
import type { CollabRequestRow } from '@etoile/persistence';
import type { CollabSheetApi } from './CollabSheet.tsx';
import { Icon } from '../ui/icons/index.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { playSe } from '../stage/audio.ts';
import { PlayerPicture } from '../players/Portrait.tsx';
import { Button } from '../ui/controls.tsx';
import { FaceRing, GoldMark } from '../ui/game.tsx';
import { tapProps } from '../ui/feel.ts';

/** The worker side: the three cards of a ticket. */
export interface CollabCardsApi extends CollabSheetApi {
  cards(partner: string, seed: string, recent: readonly { guest: string; scene: string }[]): Promise<CollabCards>;
  /** The labels of stored requests (names, the scene's title). */
  labels(rows: readonly CollabRequestRow[]): Promise<readonly CollabCard[]>;
}

/** The list of requests: each with its pair, scene and whether its picture is in. */
export function CollabRequests({
  view,
  cardsApi,
  onOpen,
  onClose,
}: {
  view: CollabView;
  cardsApi: CollabCardsApi;
  onOpen: (r: CollabRequestRow) => void;
  onClose: () => void;
}) {
  const [labels, setLabels] = useState<readonly CollabCard[] | null>(null);
  useEffect(() => {
    void cardsApi.labels(view.requests).then(setLabels);
  }, [cardsApi, view.requests]);
  return createPortal(
    <div className="collab-draw" role="dialog" aria-modal="true" aria-label={t('collab.requestsTitle')}>
      <div className="collab-draw-panel">
        <p className="collab-draw-title">{t('collab.requestsTitle')}</p>
        <ul className="collab-request-list">
          {view.requests.map((r, i) => {
            const l = labels?.[i];
            return (
              <li key={r.requestId}>
                <button type="button" onClick={() => onOpen(r)}>
                  <span>{t('collab.requestRow', { rarity: r.rarity, a: l?.partnerName ?? r.partner, b: l?.guestName ?? r.guest, scene: l?.sceneTitle ?? r.scene })}</span>
                  <span className={`collab-state${r.artHash ? ' done' : ''}`}>{r.artHash ? t('collab.done') : t('collab.waiting')}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="collab-draw-actions">
          <button type="button" onClick={onClose}>
            {t('collab.sheet.close')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** The tickets held and the bar to the next one; a button to use the oldest. */
export function TicketBar({ view, onUse, onRequests }: { view: CollabView; onUse: (() => void) | null; onRequests?: (() => void) | null }) {
  const share = Math.min(1, view.points / view.perTicket);
  return (
    <div className="collab-tickets">
      <span className="collab-tickets-label">
        <Icon name="star" size={16} /> {t('collab.tickets', { n: view.tickets.length })}
      </span>
      <span className="learn-meter" role="progressbar" aria-label={t('collab.toNext', { n: Math.ceil(view.perTicket - view.points) })} aria-valuemin={0} aria-valuemax={view.perTicket} aria-valuenow={Math.floor(view.points)}>
        <span style={{ width: `${share * 100}%` }} />
      </span>
      <span className="collab-tickets-next">{t('collab.toNext', { n: Math.ceil(view.perTicket - view.points) })}</span>
      {(view.tickets.length > 0 || (view.requests.length > 0 && onRequests)) && (
        <span className="collab-use">
          {view.tickets.length > 0 && (
            <button type="button" className="primary" disabled={!onUse} {...tapProps({ disabled: !onUse, onClick: () => onUse?.() }, 'decide')}>
              {t('collab.use')}
            </button>
          )}
          {view.requests.length > 0 && onRequests && (
            <button type="button" onClick={onRequests}>
              {t('collab.requests', { n: view.requests.length })}
            </button>
          )}
        </span>
      )}
    </div>
  );
}

const reduced = () =>
  document.documentElement.dataset['motion'] === 'reduce' || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

/** The cards' pictures stand on violet (no club of their own). */
const CARD_CLUB = { colors: { primary: '#6a37b0', secondary: '#ffffff' } } as const;

/**
 * A card (T12-15): its back until turned, then the pair's two faces on the left; on the right the
 * rarity, the two names, the scene, the outfit and their relation as chips. The rim: SSR a rainbow,
 * SR gold, R silver; the chosen one has a ring of light.
 */
function Card({ card, open, chosen, faces, onChoose }: { card: CollabCard; open: boolean; chosen: boolean; faces: CollabCards['faces']; onChoose: () => void }) {
  const face = (key: string, name: string) => {
    const f = faces?.[key];
    return (
      <FaceRing main size={52}>
        {f ? <PlayerPicture p={f} slot="ICON" club={CARD_CLUB} size={48} label={name} /> : <span className="collab-face-blank" aria-hidden="true" />}
      </FaceRing>
    );
  };
  return (
    <button
      type="button"
      className={`collab-card rarity-${card.rarity}${open ? ' open' : ''}${chosen ? ' chosen' : ''}`}
      aria-pressed={chosen}
      disabled={!open}
      onClick={onChoose}
      aria-label={open ? t('collab.cardLabel', { rarity: card.rarity, a: card.partnerName, b: card.guestName, scene: card.sceneTitle }) : t('collab.back')}
    >
      <span className="collab-card-inner">
        <span className="collab-card-back" aria-hidden="true">★</span>
        <span className="collab-card-front">
          <span className="collab-faces" aria-hidden="true">
            {face(card.partner, card.partnerName)}
            {face(card.guest, card.guestName)}
          </span>
          <span className="collab-card-body">
            <span className="collab-card-top">
              <span className="collab-rarity">{card.rarity}</span>
              <span className="collab-pair">
                {card.partnerName} × {card.guestName}
              </span>
            </span>
            <span className="collab-scene">{card.sceneTitle}</span>
            <span className="collab-chips">
              <span className="ds-chip-static">{card.costumeJa}</span>
              {card.relations.slice(0, 2).map((r) => (
                <span key={r} className="ds-chip-static collab-relation">
                  {t(`collab.relation.${r}` as MessageKey)}
                </span>
              ))}
            </span>
          </span>
        </span>
      </span>
    </button>
  );
}

/**
 * Drawing a ticket: the ticket's cards (the same ticket always shows the same three), turned over
 * with a tap, one chosen, then the request is written. Closing keeps the ticket.
 */
export function CollabDraw({
  api,
  cardsApi,
  view,
  partner,
  onClose,
  onMade,
}: {
  api: LearningApi;
  cardsApi: CollabCardsApi;
  view: CollabView;
  /** The current partner (a ticket earned without one is the current partner's). */
  partner: string | null;
  onClose: () => void;
  onMade: (requestId: number) => void;
}) {
  const ticket = view.tickets[0];
  const owner = ticket?.partner ?? partner;
  const [cards, setCards] = useState<CollabCards | null>(null);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!ticket || !owner) return;
    const recent = view.requests.map((r) => ({ guest: r.guest, scene: r.scene }));
    void cardsApi.cards(owner, `ticket:${ticket.ticketId}`, recent).then(setCards);
  }, [ticket, owner, view.requests, cardsApi]);
  const turn = () => {
    playSe('flip');
    setOpen(true);
  };
  const make = async () => {
    if (!ticket || !cards || chosen === null) return;
    const card = cards.cards[chosen];
    if (!card) return;
    setBusy(true);
    const id = await api.useTicket(ticket.ticketId, card, cards.fanService);
    setBusy(false);
    if (id !== null) {
      playSe('ticket');
      onMade(id);
    }
  };
  const owner_ = cards?.cards[0]?.partnerName;
  return createPortal(
    <div className={`collab-draw collab-offers${reduced() ? ' still' : ''}`} role="dialog" aria-modal="true" aria-label={t('collab.drawTitle')}>
      <div className="collab-draw-panel">
        <header className="collab-offers-head">
          <span className="collab-offers-titles">
            <span className="collab-offers-use">{owner_ ? t('collab.useOf', { name: owner_ }) : t('collab.use')}</span>
            <span className="collab-draw-title">{t('collab.offersTitle')}</span>
          </span>
          <GoldMark className="collab-left">{t('collab.left', { n: view.tickets.length })}</GoldMark>
        </header>
        {!owner ? (
          <p>{t('collab.needPartner')}</p>
        ) : !cards ? (
          <p>{t('app.loading')}</p>
        ) : (
          <>
            <div className="collab-cards">
              {cards.cards.map((c, i) => (
                <Card key={`${c.guest}:${i}`} card={c} open={open} chosen={chosen === i} faces={cards.faces} onChoose={() => setChosen(i)} />
              ))}
            </div>
            <p className="collab-note">{open ? t('collab.choose') : t('collab.tapToTurn')}</p>
          </>
        )}
        <div className="collab-draw-actions">
          <Button className="collab-later" onClick={onClose}>
            {t('collab.later')}
          </Button>
          {cards && !open && (
            <Button variant="gold" big className="collab-go" onClick={turn} autoFocus>
              {t('collab.turn')}
            </Button>
          )}
          {cards && open && (
            <Button variant="gold" big className="collab-go" disabled={chosen === null || busy} onClick={() => void make()}>
              {t('collab.make')}
            </Button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** How many lines today's picture comes with (`collab.today.line.<n>` in ja.json). */
export const TODAY_LINES = 4;

/**
 * Today's picture (T12-10, docs/02 §10.11): on the day the goal is met, a finished collab picture
 * with the partner in it, big, with her line. It is also the day's learning and home background.
 */
export function CollabTodayView({
  url,
  card,
  partner,
  line,
  onClose,
}: {
  url: string;
  card: CollabCard | undefined;
  /** Today's partner (content id): the other one in the picture is named in the line. */
  partner: string;
  line: number;
  onClose: () => void;
}) {
  const speaker = card ? (card.partner === partner ? card.partnerName : card.guestName) : '';
  const other = card ? (card.partner === partner ? card.guestName : card.partnerName) : '';
  return createPortal(
    <div className="collab-today" role="dialog" aria-modal="true" aria-label={t('collab.today.title')}>
      <div className="collab-today-panel">
        <p className="collab-today-title">
          <Icon name="star" size={18} /> {t('collab.today.title')}
        </p>
        <img className="collab-today-art" src={url} alt={card ? t('collab.artOf', { a: card.partnerName, b: card.guestName }) : t('home.collabAlt')} draggable={false} />
        {card && (
          <p className="collab-today-line">
            <b>{speaker}</b>「{t(`collab.today.line.${line % TODAY_LINES}` as MessageKey, { other, scene: card.sceneTitle })}」
          </p>
        )}
        <button type="button" className="primary" {...tapProps({ onClick: onClose }, 'decide')}>
          {t('collab.sheet.close')}
        </button>
      </div>
    </div>,
    document.body,
  );
}
