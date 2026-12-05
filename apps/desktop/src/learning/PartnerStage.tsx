/**
 * The learning partner beside the card (T9-01, docs/06 §4.15): her picture with the expression of
 * the last answer, and her line in French with its translation. 「パートナーの大きさ」 (T10-06):
 * large (the right 40 % of a wide screen), small (a corner, about 15 % of a portrait screen's height,
 * her line beside her) or none (the line alone).
 * @see docs/06_ui_ux.md §4.15
 */
import type { PartnerLine } from '@etoile/content';
import type { ClubRef, PartnerData, PartnerFace } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { StagePicture } from '../stage/Stage.tsx';
import type { PartnerSize } from './partnerTalk.ts';

export function PartnerStage({
  data,
  club,
  face,
  line,
  size = 'large',
}: {
  data: PartnerData;
  club: Pick<ClubRef, 'colors'>;
  face: PartnerFace;
  /** Her last line (none when the lines are off or she has not spoken). */
  line: PartnerLine | null;
  size?: PartnerSize;
}) {
  const p = data.partner;
  if (!p) return null;
  if (size === 'none' && !line) return null;
  const art = data.faces[face] ?? data.faces.NORMAL ?? p.art;
  return (
    <aside className={`learn-partner size-${size}`} aria-label={t('partner.heading')} data-face={face}>
      {size !== 'none' && (
        <div className="learn-partner-art" key={face}>
          <StagePicture who={{ ...p, ...(art ? { art } : {}) }} club={club} />
        </div>
      )}
      {line && (
        <div className="learn-partner-line" role="status" aria-live="polite">
          <span className="learn-partner-name">{p.name}</span>
          <p lang="fr" className="learn-partner-fr">
            {line.fr}
          </p>
          <p className="learn-partner-ja">{line.ja}</p>
        </div>
      )}
    </aside>
  );
}
