/**
 * New game (docs/06 §2, docs/02 §4.2, §14): the user's club is the Las Vegas slot (ADR-004), so
 * the player picks its nickname and the difficulty. The learning-level check comes with Phase 5.
 * @see docs/06_ui_ux.md §2, docs/02_gdd.md §14
 */
import { useState } from 'react';
import { DIFFICULTIES, validNickname, type Difficulty } from '@etoile/core';
import { t } from '../i18n/index.ts';
import { CharacterSettings, type CharacterChoice } from './CharacterSettings.tsx';

export interface NewGameChoice {
  readonly difficulty: Difficulty;
  readonly nickname: string;
  readonly character: CharacterChoice;
}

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
      className="new-game"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok && !busy) onStart({ difficulty, nickname: nickname.trim(), character });
      }}
    >
      <h2>{t('newGame.heading')}</h2>
      <fieldset>
        <legend>{t('newGame.team')}</legend>
        <p>{t('newGame.city', { city })}</p>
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
        {DIFFICULTIES.map((d) => (
          <label key={d} className="choice">
            <input
              type="radio"
              name="difficulty"
              value={d}
              checked={difficulty === d}
              onChange={() => setDifficulty(d)}
            />
            <strong>{t(`difficulty.${d}`)}</strong>
            <span className="help">{t(`difficulty.${d}.desc`)}</span>
          </label>
        ))}
      </fieldset>
      <h3>{t('newGame.character')}</h3>
      <CharacterSettings value={character} busy={busy} onChange={setCharacter} />
      <div className="actions">
        <button type="submit" disabled={!ok || busy}>
          {busy ? t('newGame.creating') : t('newGame.start')}
        </button>
        <button type="button" onClick={onBack} disabled={busy}>
          {t('common.back')}
        </button>
      </div>
    </form>
  );
}
