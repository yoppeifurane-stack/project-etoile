/**
 * The player detail (docs/06 §4.4): tabs. Overview (card, profile), attributes (the 48 by group
 * with ranks, position fit, scheme fit and why), abilities (effect, counters), chemistry, visual
 * (imported pictures, T3-12), costume. Growth, stats, character and history are not shown until
 * they have a screen (T11-10: no tab that cannot be pressed).
 * @see docs/06_ui_ux.md §4.4
 */
import { useState } from 'react';
import type { ClubRef, RosterPlayer } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { PlayerCard } from './PlayerCard.tsx';
import { AbilityChip, RankBadge, tk } from './parts.tsx';
import { VisualTab, type VisualActions } from './VisualTab.tsx';
import { Wardrobe, type WardrobeApi } from './Wardrobe.tsx';

/** docs/04 §2 groups, by their first attribute code (the order of ATTR_CODES). */
const GROUPS: readonly (readonly [string, number])[] = [
  ['physical', 7], ['mental', 4], ['carrying', 4], ['receiving', 6],
  ['passing', 10], ['blocking', 5], ['defense', 10], ['kicking', 2],
]; // prettier-ignore

/** Positions shown in the fit list besides the own: proficiency from this value (judgement, T3-05). */
const FIT_SHOWN = 50;

const TABS = ['overview', 'attrs', 'abilities', 'chemistry', 'visual', 'costume'] as const;
type Tab = (typeof TABS)[number];

export function PlayerDetail({
  p,
  club,
  onBack,
  visual,
  now = () => new Date().toISOString(),
  initialTab = 'overview',
  onKnackFocus,
  wardrobe,
}: {
  p: RosterPlayer;
  club: ClubRef;
  onBack: () => void;
  /** The visual tab's jobs (T3-12). */
  visual?: VisualActions;
  now?: () => string;
  initialTab?: Tab;
  /** Points her knacks at an ability (none: her nearest epiphany; T6-11). */
  onKnackFocus?: (ability: string | undefined) => void;
  /** Her outfits (T6-15). */
  wardrobe?: WardrobeApi;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  let at = 0;
  const groups = GROUPS.map(([g, n]) => {
    const rows = p.attrs.slice(at, at + n);
    at += n;
    return [g, rows] as const;
  });
  return (
    <section className="player-detail" aria-label={p.name}>
      <button type="button" onClick={onBack}>
        {t('player.back')}
      </button>
      <h2>
        {p.name} <span className="help">{p.position}</span>
      </h2>
      <div role="tablist" className="tabs">
        {TABS.map((x) => (
          <button
            key={x}
            type="button"
            role="tab"
            aria-selected={tab === x}
            disabled={(x === 'visual' && !visual) || (x === 'costume' && !wardrobe)}
            onClick={() => setTab(x)}
          >
            {tk(`player.tab.${x}`)}
          </button>
        ))}
      </div>
      {tab === 'overview' && (
        <div className="detail-grid">
          <PlayerCard p={p} club={club} />
          <div>
            <h3>{t('player.profile')}</h3>
            <ul className="plain">
              <li>{t('player.height', { cm: p.heightCm })}</li>
              <li>{t('player.weight', { kg: p.weightKg })}</li>
              <li>{t('player.hand', { hand: tk(`hand.${p.handedness}`) })}</li>
              <li>{t('player.region', { region: tk(`region.${p.region}`) })}</li>
              <li>{t('player.lang', { lang: tk(`lang.${p.nativeLang}`) })}</li>
            </ul>
            <h3>{t('player.contract')}</h3>
            <p className="help">{t('roster.contractLater')}</p>
            <h3>{t('player.season')}</h3>
            <p>{t('player.none')}</p>
          </div>
        </div>
      )}
      {tab === 'attrs' && (
        <div className="detail-attrs">
          <div className="attr-groups">
            {groups.map(([g, rows]) => (
              <table key={g} className="attr-table">
                <caption>{tk(`attrGroup.${g}`)}</caption>
                <tbody>
                  {rows.map((a) => (
                    <tr key={a.key} className={`rank-${a.rank}`}>
                      <th>
                        {tk(`attr.${a.key}`)} <span className="help">{a.key}</span>
                      </th>
                      <td>
                        <RankBadge rank={a.rank} /> {a.value}
                      </td>
                      <td className="bar-cell">
                        <span className="bar" style={{ width: `${a.value}%` }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
          <div>
            <h3>{t('player.fit')}</h3>
            <ul className="plain">
              {p.fit
                .filter((f) => f.position === p.position || f.proficiency >= FIT_SHOWN)
                .map((f) => (
                  <li key={f.position}>
                    {t('player.fitRow', { pos: f.position, fit: f.proficiency, ovr: f.ovr })}
                  </li>
                ))}
            </ul>
            <p className="help">{t('player.fitHidden', { min: FIT_SHOWN })}</p>
            {p.schemeFit ? (
              <>
                <h3>{t('player.scheme', { fit: p.schemeFit.fit })}</h3>
                {p.schemeFit.families.every((f) => Math.abs(f.contribution) < 0.05) ? (
                  <p className="help">{t('player.schemeNeutral')}</p>
                ) : (
                  <p className="help">{t('player.schemeWhy')}</p>
                )}
                <ul className="plain">
                  {p.schemeFit.families
                    .filter((f) => Math.abs(f.contribution) >= 0.05)
                    .map((f) => (
                      <li key={f.family}>
                        {tk(`scheme.${f.family}`)} {f.contribution >= 0 ? '▲' : '▼'}
                        {Math.abs(f.contribution).toFixed(1)}
                      </li>
                    ))}
                </ul>
              </>
            ) : (
              <p className="help">{t('player.schemeNone')}</p>
            )}
          </div>
        </div>
      )}
      {tab === 'abilities' && (
        <>
          {p.abilities.length === 0 ? (
            <p>{t('player.noAbilities')}</p>
          ) : (
            <ul className="ability-list">
              {p.abilities.map((a) => (
                <li key={a.id}>
                  <AbilityChip a={a} />{' '}
                  <span className="help">
                    {a.name}・{tk(`rarity.${a.rarity}`)}
                  </span>
                  <p>{a.description}</p>
                  {a.counters.length > 0 && (
                    <p className="help">
                      {t('player.counters')}：
                      {a.counters
                        .map((k) => t('player.counter', { name: k.nameJa, effect: k.effect }))
                        .join('、')}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
          <h3>{t('player.growth.candidates')}</h3>
          <p className="help">{t('player.growth.candidatesHelp')}</p>
          {p.growth.candidates.length === 0 ? (
            <p>{t('player.growth.none')}</p>
          ) : (
            <ul className="plain">
              {p.growth.candidates.map((x) => (
                <li key={x.nameJa}>
                  {t('player.growth.candidate', { name: x.nameJa, rarity: tk(`rarity.${x.rarity}`), level: x.level, min: x.minLevel })}
                  {x.level >= x.minLevel ? ` ${t('player.growth.ready')}` : ''}
                </li>
              ))}
            </ul>
          )}
          <h3>{t('player.knack.heading')}</h3>
          <p className="help">{t('player.knack.help')}</p>
          {p.growth.knacks.length === 0 ? (
            <p>{t('player.knack.none')}</p>
          ) : (
            <ul className="plain">
              {p.growth.knacks.map((k) => (
                <li key={k.id}>
                  {k.toNext === undefined
                    ? t('player.knack.line', { name: k.nameJa, level: k.level })
                    : t('player.knack.lineProgress', { name: k.nameJa, level: k.level, rest: k.toNext })}
                </li>
              ))}
            </ul>
          )}
          {p.growth.knackChoices.length > 0 && onKnackFocus && (
            <label>
              {t('player.knack.focus')}{' '}
              <select value={p.growth.knackFocus ?? ''} onChange={(e) => onKnackFocus(e.target.value || undefined)}>
                <option value="">{t('player.knack.auto')}</option>
                {p.growth.knackChoices.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.nameJa}
                  </option>
                ))}
              </select>
            </label>
          )}
          {p.growth.lines.length > 0 && (
            <>
              <h3>{t('player.growth.lines')}</h3>
              <ul className="plain">
                {p.growth.lines.map((l) => (
                  <li key={`${l.kind}-${l.from}`}>
                    {tk(`player.growth.${l.kind}`, { from: l.from, to: l.to, level: l.level, min: l.minLevel, games: l.games, minGames: l.minGames })}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      {tab === 'chemistry' &&
        (p.chemistry.length === 0 ? (
          <p>{t('player.noChemistry')}</p>
        ) : (
          // A row a teammate: her name, a gauge of 0–100 and the value big (T11-10).
          <ul className="chem-list">
            {p.chemistry.map((x) => {
              const v = Math.round(x.value);
              return (
                <li key={x.id} className={v >= 60 ? 'strong' : ''}>
                  <span className="chem-name">{x.name}</span>
                  <span className="chem-gauge" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} aria-label={t('player.chemOf', { name: x.name })}>
                    <span style={{ width: `${Math.min(100, Math.max(0, v))}%` }} />
                  </span>
                  <b className="big-num">{v}</b>
                </li>
              );
            })}
          </ul>
        ))}
      {tab === 'costume' && wardrobe && <Wardrobe api={wardrobe} />}
      {tab === 'visual' && visual && (
        <VisualTab key={p.id} p={p} club={club} actions={visual} now={now} />
      )}
    </section>
  );
}
