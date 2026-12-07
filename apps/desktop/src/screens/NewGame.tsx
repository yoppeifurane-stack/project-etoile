/**
 * New game (docs/06 §2, docs/02 §4.2, §14): the user's club is the expansion slot (ADR-004; Paris since ADR-020), so
 * the player picks its nickname and the difficulty. The learning-level check comes with Phase 5.
 * @see docs/06_ui_ux.md §2, docs/02_gdd.md §14
 */
import { useState } from 'react';
import { DIFFICULTIES, validNickname, type Difficulty } from '@etoile/core';
import { t } from '../i18n/index.ts';
import { Icon } from '../ui/icons/index.ts';
import { Button, Segmented } from '../ui/controls.tsx';
import { CharacterSettings, type CharacterChoice } from './CharacterSettings.tsx';

export interface NewGameChoice {
  readonly difficulty: Difficulty;
  readonly nickname: string;
  readonly character: CharacterChoice;
}

/** The new game screen. @see docs/06_ui_ux.md §2 */
export function NewGame({
  city,
  defaultNickname,
  busy,
  onStart,
  onBack,
}: {
  city: string;
  defaultNickname: string;
  busy: boolean;
  onStart: (c: NewGameChoice) => void;
  onBack: () => void;
}) {
  const [nickname, setNickname] = useState(defaultNickname);
  const [difficulty, setDifficulty] = useState<Difficulty>('NORMAL');
  const [character, setCharacter] = useState<CharacterChoice>({ fanService: 1, romance: 1, display: 'FULL', partners: 'MANY' });
  const ok = validNickname(nickname);
  return (
    <form
      className="new-game ds-new-game"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok && !busy) onStart({ difficulty, nickname: nickname.trim(), character });
      }}
    >
      <h2>{t('newGame.heading')}</h2>
      <fieldset>
        <legend>{t('newGame.team')}</legend>
        <p>{t('newGame.city', { city })}</p>
        <p className="help">{t('newGame.story')}</p>
        <label>
          {t('newGame.nickname')}{' '}
          <input
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            aria-invalid={!ok}
            maxLength={24}
          />
        </label>
        <p className="help">{ok ? t('newGame.nicknameHelp') : t('newGame.nicknameInvalid')}</p>
      </fieldset>
      <fieldset>
        <legend>{t('newGame.difficulty')}</legend>
        {/* T12-16: a switch of the four instead of radio buttons; the chosen one's line below. */}
        <Segmented
          label={t('newGame.difficulty')}
          options={DIFFICULTIES.map((d) => ({ id: d, label: t(`difficulty.${d}`) }))}
          value={difficulty}
          onChange={setDifficulty}
        />
        <p className="help">{t(`difficulty.${difficulty}.desc`)}</p>
      </fieldset>
      <h3>{t('newGame.character')}</h3>
      <CharacterSettings value={character} busy={busy} onChange={setCharacter} />
      <div className="actions">
        <Button type="submit" variant="primary" big chevron className="main-action" disabled={!ok || busy}>
          {t('newGame.start')}
        </Button>
        <Button onClick={onBack} disabled={busy}>
          {t('common.back')}
        </Button>
      </div>
      {/* While the league is made (T11-04): a screen of its own that shows it is working. */}
      {busy && (
        <div className="creating" role="status" aria-live="polite">
          <div className="creating-card">
            <span className="creating-star" aria-hidden="true">
              <Icon name="star" size={44} />
            </span>
            <p className="creating-title">{t('newGame.creating')}</p>
            <span className="creating-bar" aria-hidden="true">
              <span />
            </span>
            <p className="help">{t('newGame.creatingHint', { team: `${city} ${nickname.trim()}` })}</p>
          </div>
        </div>
      )}
    </form>
  );
}
