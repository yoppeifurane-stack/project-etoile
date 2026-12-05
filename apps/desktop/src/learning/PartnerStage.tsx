/**
 * The learning partner beside the card (T9-01, docs/06 §4.15): her picture large (the right 40 %
 * of a landscape screen, the top 40 % of a portrait one) with the expression of the last answer,
 * and her line in French with its translation.
 * @see docs/06_ui_ux.md §4.15
 */
import type { PartnerLine } from '@etoile/content';
import type { ClubRef, PartnerData, PartnerFace } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { StagePicture } from '../stage/Stage.tsx';

export function PartnerStage({
  data,
  club,
  face,
  line,
}: {
  data: PartnerData;
  club: Pick<ClubRef, 'colors'>;
  face: PartnerFace;
  /** Her last line (none when the lines are off or she has not spoken). */
  line: PartnerLine | null;
}) {
  const p = data.partner;
  if (!p) return null;
  const art = data.faces[face] ?? data.faces.NORMAL ?? p.art;
  return (
    <aside className="learn-partner" aria-label={t('partner.heading')} data-face={face}>
      <div className="learn-partner-art" key={face}>
        <StagePicture who={{ ...p, ...(art ? { art } : {}) }} club={club} />
      </div>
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
