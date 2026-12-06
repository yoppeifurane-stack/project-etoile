/**
 * The opponent's scouting (docs/06 §4.7), simple version: its plan's run/pass lean, what its
 * coaches are expected to call (the engine's coaches asked outside a match, as for the game plan),
 * and its key players with their abilities. Season tendencies, the last three games and the accuracy
 * by the analytics staff come with the season (Phase 4).
 * @see docs/06_ui_ux.md §4.7
 */
import type { GameplanData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { AbilityChip } from '../players/parts.tsx';
import { coverageLine, familyLine, playerLabel } from './Gameplan.tsx';

export function Scouting({ data }: { data: GameplanData }) {
  const opp = data.opponent;
  if (!opp)
    return (
      <section className="scouting" aria-label={t('scouting.heading')}>
        <h2>{t('scouting.heading')}</h2>
        <p className="help">{t('gameplan.noOpponent')}</p>
      </section>
    );
  const qb = opp.players.find((p) => p.id === opp.qb);
  return (
    <section className="scouting" aria-label={t('scouting.heading')}>
      <h2>{t('scouting.heading')}</h2>
      <h3>
        {t('gameplan.opponent', {
          turn: opp.turnCode,
          venue: t(opp.venue === 'HOME' ? 'gameplan.home' : 'gameplan.away'),
          name: opp.club.name,
        })}
      </h3>
      <div className="gp-columns">
        <div className="ds-panel scout-panel">
          <h4>{t('scouting.offense')}</h4>
          <dl className="kv">
            <dt>{t('scouting.lean')}</dt>
            <dd>{t('gameplan.ratioValue', { run: 100 - opp.passRatio, pass: opp.passRatio })}</dd>
            <dt>{t('scouting.runShare')}</dt>
            <dd>{Math.round(opp.offense.runPct)}%</dd>
            <dt>{t('scouting.passEarly')}</dt>
            <dd>{Math.round(opp.offense.passEarlyPct)}%</dd>
            <dt>{t('scouting.passThird')}</dt>
            <dd>{Math.round(opp.offense.passThirdPct)}%</dd>
            <dt>{t('scouting.families')}</dt>
            <dd>{familyLine(opp.offense, 8)}</dd>
            {qb && (
              <>
                <dt>{t('scouting.qb')}</dt>
                <dd>
                  {t('scouting.qbLine', { player: playerLabel(qb), ovr: qb.ovr, spd: qb.spd })}
                </dd>
              </>
            )}
          </dl>
        </div>
        <div className="ds-panel scout-panel">
          <h4>{t('scouting.defense')}</h4>
          <dl className="kv">
            <dt>{t('scouting.coverages')}</dt>
            <dd>{coverageLine(opp.defense, data.coverages, 7)}</dd>
            <dt>{t('scouting.blitz')}</dt>
            <dd>
              {t('scouting.blitzLine', {
                all: Math.round(opp.defense.blitzPct),
                third: Math.round(opp.defense.blitzThirdPct),
              })}
            </dd>
          </dl>
        </div>
      </div>
      <h4>{t('scouting.keyPlayers')}</h4>
      <ul className="ds-rowcards scout-players" aria-label={t('scouting.keyPlayers')}>
        {opp.players.map((p) => (
          <li key={p.id} className="ds-rowcard">
            <span className="ds-rowcard-main">
              <b className="scout-name">{playerLabel(p)}</b>
              <span className="scout-abilities">
                <small>{t('scouting.col.abilities')}</small>{' '}
                {p.abilities.length === 0 ? '—' : p.abilities.map((a) => <AbilityChip key={a.nameJa} a={a} />)}
              </span>
            </span>
            <span className="scout-ovr">
              <small>OVR</small> <b className="ds-num">{p.ovr}</b>
            </span>
          </li>
        ))}
      </ul>
      <p className="help">{t('scouting.note')}</p>
    </section>
  );
}
