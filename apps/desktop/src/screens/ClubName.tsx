/**
 * The club's name in the settings (T6-01, docs/02 §4.3): the expansion club's nickname can be
 * changed at any time (the city stays).
 * @see docs/02_gdd.md §4.3
 */
import { useState } from 'react';
import { validNickname } from '@etoile/core';
import { t } from '../i18n/index.ts';
import { Button } from '../ui/controls.tsx';

/** The club's name in the settings. @see docs/02_gdd.md §4.3 */
export function ClubName({ current, busy, onRename }: { current: string; busy: boolean; onRename: (nickname: string) => void }) {
  const [nickname, setNickname] = useState('');
  const ok = validNickname(nickname);
  return (
    <form
      className="club-name card"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok && !busy) onRename(nickname.trim());
      }}
    >
      <p>{t('settings.clubName', { name: current })}</p>
      <label>
        {t('newGame.nickname')}{' '}
        <input value={nickname} onChange={(e) => setNickname(e.target.value)} aria-invalid={nickname !== '' && !ok} maxLength={24} />
      </label>
      <Button type="submit" variant="secondary" disabled={!ok || busy}>
        {t('settings.rename')}
      </Button>
    </form>
  );
}
