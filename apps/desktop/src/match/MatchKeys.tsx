/**
 * 「今日の鍵」 (T20-01, docs/02 §17.4): before watching, three cards — the coach's plan and two named
 * keys — with the opponent's tendency and the club's strength above them. A card sets this game's
 * plan only; 「このまま観戦」 keeps the plan as it is. Each card's numbers are the game plan screen's
 * own preview of that plan (whole numbers).
 * @see docs/02_gdd.md §17.4
 */
import type { MatchKeysData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { Button } from '../ui/controls.tsx';
import { tapProps } from '../ui/feel.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { RivalAce } from './RivalAce.tsx';

/** The card's name: the coach's, or the key's (`ja.json`). */
export const keyName = (id: string) => (id === 'COACH' ? t('matchKey.coach') : tk(`matchKey.name.${id}`));

export function MatchKeys({ data, busy, onChoose, onClose }: { data: MatchKeysData; busy: boolean; onChoose: (key: string | null) => void; onClose: () => void }) {
  const tend = data.tendency;
  return (
    <Sheet
      title={t('matchKey.heading')}
      onClose={onClose}
      className="match-keys"
      footer={
        <Button onClick={() => onChoose(null)} disabled={busy}>
          {t('matchKey.skip')}
        </Button>
      }
    >
      <p className="match-keys-scout">
        {t('matchKey.tendency', { team: data.opponent.name, run: tend.runPct, blitz: tend.blitzPct })}
        {tend.coverage ? ` ${t('matchKey.coverage', { coverage: tend.coverage })}` : ''}
      </p>
      {data.rival && (
        <p className="match-keys-rival">
          <RivalAce ace={data.rival} />
        </p>
      )}
      <p className="match-keys-strength">{t('matchKey.strength', { unit: tk(`matchKey.unit.${data.strength}`) })}</p>
      <div className="match-keys-cards" role="list">
        {data.cards.map((c) => (
          <button
            key={c.id}
            type="button"
            role="listitem"
            className={`match-key-card lean-${c.lean}${data.chosen === c.id ? ' chosen' : ''}`}
            disabled={busy}
            aria-label={`${keyName(c.id)} ${t('matchKey.preview', { run: c.runPct, blitz: c.blitzPct, deep: tk(`matchKey.deep.${c.deepShots}`) })}`}
            {...tapProps({ onClick: () => onChoose(c.id), disabled: busy }, 'decide')}
          >
            <span className="match-key-name">
              {keyName(c.id)}
              {c.id === 'COACH' && <span className="match-key-tag">{t('matchKey.coachTag')}</span>}
            </span>
            <span className="match-key-preview">{t('matchKey.preview', { run: c.runPct, blitz: c.blitzPct, deep: tk(`matchKey.deep.${c.deepShots}`) })}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}
