/**
 * The opponent's ace by face (T22-03, docs/02 §17.8): her picture in her club's colors, 「相手のエース」,
 * her name and position. On 「今日の鍵」 and inside the main character's line the night before.
 * @see docs/02_gdd.md §17.8
 */
import type { RivalAce as Ace } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { PlayerPicture } from '../players/Portrait.tsx';

export function RivalAce({ ace, size = 44 }: { ace: Ace; size?: number }) {
  return (
    <span className="rival-ace" style={{ ['--club' as string]: ace.club.colors.primary }}>
      <PlayerPicture p={ace} slot="ICON" club={ace.club} size={size} label={ace.name} />
      <span className="rival-ace-text">
        <span className="rival-ace-tag">{t('rival.ace')}</span>
        <b className="rival-ace-name">{ace.name}</b>
        <span className="rival-ace-sub">{t('rival.who', { club: ace.club.abbr, position: ace.position })}</span>
      </span>
    </span>
  );
}
