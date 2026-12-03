/**
 * The player card (docs/06 §4.3): stars, number, club, name, position, age, OVR, play style, the
 * display stats with ranks, abilities, form. The portrait is the generated one (T3-11; imported
 * pictures with T3-12); the
 * potential stays unknown until scouting (the true grade is hidden, docs/02 §6.2).
 * @see docs/06_ui_ux.md §4.3
 */
import type { ClubRef, RosterPlayer } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { AbilityChip, RankBadge, Stars, tk } from './parts.tsx';
import { Portrait } from './Portrait.tsx';

export function PlayerCard({ p, club }: { p: RosterPlayer; club: ClubRef }) {
  return (
    <article
      className="player-card"
      style={{ borderTopColor: club.colors.primary }}
      aria-label={p.name}
    >
      <header>
        <Stars n={p.stars} />
        <span className="card-no">
          {p.jersey !== undefined ? `#${p.jersey}` : ''} {club.abbr}
        </span>
      </header>
      <div className="card-body">
        <div className="portrait">
          <Portrait
            seed={p.portrait.seed}
            appearance={p.portrait.appearance}
            club={club}
            {...(p.jersey !== undefined ? { jersey: p.jersey } : {})}
            size={112}
            label={p.name}
          />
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
                  <th>{s.ja}</th>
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
