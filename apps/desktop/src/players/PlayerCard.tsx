/**
 * The player card (docs/06 §4.3): stars, number, club, name, position, age, OVR, play style, the
 * display stats with ranks, abilities, form. The picture is the imported CARD (T3-12) or the
 * generated portrait (T3-11); the potential stays unknown until scouting (the true grade is hidden, docs/02 §6.2).
 * @see docs/06_ui_ux.md §4.3
 */
import { Term } from '../help/Term.tsx';
import type { ClubRef, RosterPlayer } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { AbilityChip, RankBadge, Stars, tk } from './parts.tsx';
import { PlayerPicture } from './Portrait.tsx';

export function PlayerCard({
  p,
  club,
  live = false,
}: {
  p: RosterPlayer;
  club: ClubRef;
  /** Cut the picture on screen (the crop editor's preview). */
  live?: boolean;
}) {
  // A Legendary holder's card has the ÉTOILE hologram frame (docs/06 §3.1).
  const legendary = p.abilities.some((a) => a.rarity === 'LEGENDARY');
  return (
    <article
      className={legendary ? 'player-card etoile-frame' : 'player-card'}
      style={legendary ? {} : { borderTopColor: club.colors.primary }}
      aria-label={p.name}
    >
      {legendary && (
        <span className="etoile-mark" aria-hidden="true">
          ÉTOILE
        </span>
      )}
      <header>
        <Stars n={p.stars} />
        <span className="card-no">
          {p.jersey !== undefined ? `#${p.jersey}` : ''} {club.abbr}
        </span>
      </header>
      <div className="card-body">
        <div className="portrait">
          <PlayerPicture p={p} slot="CARD" club={club} size={112} label={p.name} live={live} />
        </div>
        <div>
          <h3>{p.name}</h3>
          <p>
            {p.position} {t('card.age', { age: p.age })} {t('card.ovr', { ovr: p.ovr })}
          </p>
          <p className="help">{p.archetype}</p>
          <table className="card-stats">
            <tbody>
              {p.stats.map((s) => (
                <tr key={s.key}>
                  <th>
                    <Term id={`ATTR_${s.key}`}>{s.ja}</Term>
                  </th>
                  <td>
                    <RankBadge rank={s.rank} /> {s.value}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card-abilities">
        {p.abilities.map((a) => (
          <AbilityChip key={a.id} a={a} />
        ))}
      </div>
      <footer className="help">
        {t('card.condition', { condition: tk(`condition.${p.condition}`) })}
        {'　'}
        {t('card.potential', { value: t('card.potentialUnknown') })}
      </footer>
    </article>
  );
}
