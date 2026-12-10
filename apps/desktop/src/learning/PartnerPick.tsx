/**
 * Choosing the learning partner (T24-02, ADR-027, docs/06 §4.15): the 16 mains' face cards first
 * (any of them, in any save), then the club's French speakers in a list (this save alone; only the
 * club's — one line says so), and 「パートナーなし」 at the foot. The cards are the study's entrance
 * cards (`.study-cards`), the list the team's rows.
 * @see docs/02_gdd.md §10.8, docs/06_ui_ux.md §4.15
 */
import type { ClubRef, PartnerData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { StagePicture } from '../stage/Stage.tsx';
import { Button } from '../ui/controls.tsx';
import { Sheet } from '../ui/Sheet.tsx';

/** The sheet of the partner's choice. `onMain` a main's content id, `onPlayer` a speaker's player id, `onNone` none. */
export function PartnerPick({
  data,
  club,
  onMain,
  onPlayer,
  onNone,
  onClose,
}: {
  data: PartnerData;
  club: Pick<ClubRef, 'colors'>;
  onMain: (key: string) => void;
  onPlayer: (id: string) => void;
  onNone?: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet title={t('partner.pickTitle')} onClose={onClose} className="partner-pick-sheet" footer={<Button onClick={onClose}>{t('sheet.close')}</Button>}>
      <ul className="study-cards partner-cards" aria-label={t('partner.mains')}>
        {data.choices.map((c) => {
          const chosen = data.key === c.key;
          return (
            <li key={c.key}>
              <button
                type="button"
                className={`study-card-pick partner-card${chosen ? ' chosen' : ''}`}
                aria-pressed={chosen}
                aria-label={t('partner.cardLabel', { name: c.name })}
                onClick={() => onMain(c.key)}
              >
                <span className="study-card-face">
                  <StagePicture who={c.who} club={club} />
                </span>
                <b className="study-card-name">{c.name}</b>
                <span className="study-card-count">{c.onClub ? t('partner.cardLevel', { n: c.level }) : c.here ? t('partner.cardAway') : t('partner.cardAbsent')}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <h3 className="partner-speakers-heading">{t('partner.speakers')}</h3>
      <p className="muted partner-speakers-note">{t('partner.speakersNote')}</p>
      {data.speakers.length === 0 ? (
        <p className="muted">{t('partner.speakersNone')}</p>
      ) : (
        <ul className="partner-speakers">
          {data.speakers.map((s) => {
            const chosen = data.player === s.playerId;
            return (
              <li key={s.playerId}>
                <button type="button" className={`ds-rowcard partner-speaker${chosen ? ' chosen' : ''}`} aria-pressed={chosen} onClick={() => onPlayer(s.playerId)}>
                  <b>{s.name}</b>
                  <span className="muted">{t('partner.speakerMeta', { pos: s.position, n: s.level })}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {onNone && (
        <Button variant="plain" className="partner-none" onClick={onNone}>
          {t('partner.nobodyPick')}
        </Button>
      )}
    </Sheet>
  );
}
