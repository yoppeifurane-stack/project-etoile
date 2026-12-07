/**
 * The player's detail (docs/06 §4.4, T12-14): her picture over the top half (arrows and a swipe to
 * the previous and next player of the team's order; 「戻る」, 「3 / 45」 and 「衣装」 on top), her name
 * tag and the gold 「主要キャラ・潜在 S」 under it, and a sheet below: the OVR box, the switch
 * 能力／特殊能力／プロフィール (six status rows; her abilities; her profile), 「アルバム」 and
 * 「話しかける」. The rest opens in sheets from below: every attribute with the position and scheme
 * fit, the epiphanies and knacks, the chemistry, the pictures (T3-12) and the outfits (T6-15).
 * Without her picture, the generated portrait.
 * @see docs/06_ui_ux.md §4.4
 */
import { useCallback, useRef, useState, type PointerEvent } from 'react';
import type { ClubRef, RosterPlayer } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { AbilityChip, RankBadge, Stars, tk } from './parts.tsx';
import { PlayerPicture } from './Portrait.tsx';
import { VisualTab, type VisualActions } from './VisualTab.tsx';
import { Wardrobe, type WardrobeApi } from './Wardrobe.tsx';
import { Button, Picker, Segmented } from '../ui/controls.tsx';
import { GoldMark, NameTag, StatRow } from '../ui/game.tsx';
import { Icon } from '../ui/icons/Icon.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { TOPIC_COSTS, TopicCount, type TopicGate } from '../learning/Topics.tsx';
import { PairWordBook } from '../learning/PairWords.tsx';
import type { PairWord } from '@etoile/persistence';

/** docs/04 §2 groups, by their first attribute code (the order of ATTR_CODES). */
const GROUPS: readonly (readonly [string, number])[] = [
  ['physical', 7], ['mental', 4], ['carrying', 4], ['receiving', 6],
  ['passing', 10], ['blocking', 5], ['defense', 10], ['kicking', 2],
]; // prettier-ignore

/** Positions shown in the fit list besides the own: proficiency from this value (judgement, T3-05). */
const FIT_SHOWN = 50;
/** The abilities in the sheet's tab (the rest in 「閃き・コツ」's sheet, none hidden). */
const ABILITIES_SHOWN = 3;
/** A swipe this wide (px) turns to the next or previous player. */
const SWIPE = 50;

type Tab = 'attrs' | 'abilities' | 'profile';
type Panel = 'attrs' | 'growth' | 'chemistry' | 'visual' | 'costume' | 'pairWords' | null;

export function PlayerDetail({
  p,
  club,
  onBack,
  visual,
  now = () => new Date().toISOString(),
  initialTab,
  onKnackFocus,
  wardrobe,
  index,
  total,
  onPrev,
  onNext,
  onTalk,
  onAlbum,
  topics,
  pairWords,
}: {
  p: RosterPlayer;
  club: ClubRef;
  onBack: () => void;
  /** The pictures' jobs (T3-12). */
  visual?: VisualActions;
  now?: () => string;
  /** Opens with the pictures' sheet (from the visual setup). */
  initialTab?: 'visual';
  /** Points her knacks at an ability (none: her nearest epiphany; T6-11). */
  onKnackFocus?: (ability: string | undefined) => void;
  /** Her outfits (T6-15). */
  wardrobe?: WardrobeApi;
  /** Her place in the team's order shown (0-based) and its length, for 「3 / 45」. */
  index?: number;
  total?: number;
  onPrev?: () => void;
  onNext?: () => void;
  /** Talks with her (only at a time for actions; none: the button is off). */
  onTalk?: () => void;
  /** The album (her pictures and events). */
  onAlbum?: () => void;
  /** Topics (ADR-021, T15-02): shown in the heading; a talk needs its cost (else 「あと n 問」 first). */
  topics?: TopicGate | undefined;
  /** Her pair word book from learning.db (T15-07; a unique character's). */
  pairWords?: ((key: string) => Promise<PairWord[]>) | undefined;
}) {
  const [tab, setTab] = useState<Tab>('attrs');
  const [panel, setPanel] = useState<Panel>(initialTab === 'visual' && visual ? 'visual' : null);
  const touch = useRef<number | null>(null);
  const main = p.character?.main === true;
  const charKey = p.character?.key;
  const bookOf = useCallback(() => (pairWords && charKey ? pairWords(charKey) : Promise.resolve([])), [pairWords, charKey]);
  let at = 0;
  const groups = GROUPS.map(([g, n]) => {
    const rows = p.attrs.slice(at, at + n);
    at += n;
    return [g, rows] as const;
  });
  const swipe = {
    onPointerDown: (e: PointerEvent) => {
      touch.current = e.clientX;
    },
    onPointerUp: (e: PointerEvent) => {
      const x = touch.current;
      touch.current = null;
      if (x === null) return;
      const dx = e.clientX - x;
      if (dx <= -SWIPE) onNext?.();
      else if (dx >= SWIPE) onPrev?.();
    },
  };
  return (
    <section className={`player-detail char-detail${main ? ' main' : ''}`} aria-label={p.name}>
      <div className="cd-top" {...swipe}>
        <div className="cd-bar">
          <Button className="cd-back" onClick={onBack} aria-label={t('player.back')}>
            <Icon name="back" size={20} />
            {t('team.back')}
          </Button>
          {index !== undefined && total !== undefined && (
            <span className="cd-count ds-num" aria-label={t('team.countLabel', { n: index + 1, total })}>
              {index + 1} / {total}
            </span>
          )}
          <span className="cd-bar-end">
            {visual && (
              <Button className="cd-icon" aria-label={tk('player.tab.visual')} onClick={() => setPanel('visual')}>
                <Icon name="image" size={20} />
              </Button>
            )}
            <Button className="cd-costume" disabled={!wardrobe} onClick={() => setPanel('costume')}>
              <Icon name="shirt" size={20} />
              {tk('player.tab.costume')}
            </Button>
          </span>
        </div>
        <div className="cd-picture">
          <PlayerPicture p={{ portrait: p.portrait, art: p.art, jersey: p.jersey }} slot="CARD" club={club} size={240} label={p.name} />
        </div>
        {onPrev && (
          <button type="button" className="cd-arrow prev" aria-label={t('team.prev')} onClick={onPrev}>
            <Icon name="chevronLeft" size={24} />
          </button>
        )}
        {onNext && (
          <button type="button" className="cd-arrow next" aria-label={t('team.next')} onClick={onNext}>
            <Icon name="chevronRight" size={24} />
          </button>
        )}
        <div className="cd-name">
          <NameTag name={p.name} position={p.position} {...(p.jersey !== undefined ? { jersey: p.jersey } : {})} />
          {main && <GoldMark>{p.potential ? t('team.mainPotential', { grade: p.potential }) : t('team.main')}</GoldMark>}
          {topics && <TopicCount topics={topics.state} />}
        </div>
      </div>
      <div className="cd-sheet">
        <div className="cd-head">
          <span className="cd-ovr" aria-label={t('team.ovrLabel', { ovr: p.ovr, rank: p.ovrRank })}>
            <span className="cd-ovr-word ds-num">OVR</span>
            <b className="ds-num">{p.ovr}</b>
            <RankBadge rank={p.ovrRank} />
          </span>
          <Segmented<Tab>
            className="cd-tabs"
            label={t('team.detailTabs')}
            value={tab}
            options={[
              { id: 'attrs', label: tk('player.tab.attrs') },
              { id: 'abilities', label: tk('player.tab.abilities') },
              { id: 'profile', label: t('player.profile') },
            ]}
            onChange={setTab}
          />
        </div>
        <div className="cd-body">
          {tab === 'attrs' && (
            <>
              <div className="cd-stats">
                {p.stats.map((s) => (
                  <StatRow key={s.key} label={s.ja} value={s.value} rank={s.rank} />
                ))}
              </div>
              <Button className="cd-more" onClick={() => setPanel('attrs')}>
                {t('team.allAttrs')}
                <Icon name="chevronRight" size={18} />
              </Button>
            </>
          )}
          {tab === 'abilities' && (
            <>
              {p.abilities.length === 0 ? (
                <p className="help">{t('player.noAbilities')}</p>
              ) : (
                <ul className="ds-rowcards cd-abilities">
                  {p.abilities.slice(0, ABILITIES_SHOWN).map((a) => (
                    <li key={a.id} className="ds-rowcard">
                      <AbilityChip a={a} />
                      <span className="cd-ability-text">{a.description}</span>
                    </li>
                  ))}
                </ul>
              )}
              <Button className="cd-more" onClick={() => setPanel('growth')}>
                {p.abilities.length > ABILITIES_SHOWN ? t('team.moreAbilities', { n: p.abilities.length - ABILITIES_SHOWN }) : t('team.growth')}
                <Icon name="chevronRight" size={18} />
              </Button>
            </>
          )}
          {tab === 'profile' && (
            <>
              <dl className="cd-profile">
                <div>
                  <dt>{t('team.profile.age')}</dt>
                  <dd>{t('team.age', { n: p.age })}</dd>
                </div>
                <div>
                  <dt>{t('team.profile.body')}</dt>
                  <dd>
                    {p.heightCm}cm・{p.weightKg}kg
                  </dd>
                </div>
                <div>
                  <dt>{t('team.profile.hand')}</dt>
                  <dd>{tk(`hand.${p.handedness}`)}</dd>
                </div>
                <div>
                  <dt>{t('team.profile.region')}</dt>
                  <dd>{tk(`region.${p.region}`)}</dd>
                </div>
                <div>
                  <dt>{t('team.profile.lang')}</dt>
                  <dd>{tk(`lang.${p.nativeLang}`)}</dd>
                </div>
                <div>
                  <dt>{t('team.profile.style')}</dt>
                  <dd>
                    {p.archetype} <Stars n={p.stars} />
                  </dd>
                </div>
              </dl>
              <Button className="cd-more" onClick={() => setPanel('chemistry')}>
                {tk('player.tab.chemistry')}
                <Icon name="chevronRight" size={18} />
              </Button>
              {pairWords && p.character?.key && (
                <Button className="cd-more" onClick={() => setPanel('pairWords')}>
                  {t('pairWords.heading')}
                  <Icon name="chevronRight" size={18} />
                </Button>
              )}
            </>
          )}
        </div>
        <div className="cd-foot">
          <Button variant="secondary" disabled={!onAlbum} onClick={onAlbum}>
            <Icon name="image" size={18} />
            {t('team.album')}
          </Button>
          <Button variant="primary" disabled={!onTalk} onClick={onTalk && (() => (topics ? topics.need('TALK', onTalk) : onTalk()))}>
            <Icon name="bubble" size={18} />
            {t('team.talk')}
            {topics && <span className="topic-cost">{t('topics.cost', { n: TOPIC_COSTS.TALK })}</span>}
          </Button>
        </div>
      </div>

      {panel === 'attrs' && (
        <Sheet title={t('team.allAttrs')} onClose={() => setPanel(null)} className="cd-panel">
          <div className="attr-groups">
            {groups.map(([g, rows]) => (
              <section key={g} className="ds-panel attr-group" aria-label={tk(`attrGroup.${g}`)}>
                <h3>{tk(`attrGroup.${g}`)}</h3>
                <ul className="attr-rows">
                  {rows.map((a) => (
                    <li key={a.key} className={`attr-row rank-${a.rank}`}>
                      <span className="attr-name">
                        {tk(`attr.${a.key}`)} <span className="help">{a.key}</span>
                      </span>
                      <RankBadge rank={a.rank} />
                      <b className="ds-num">{a.value}</b>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <section className="ds-panel">
            <h3>{t('player.fit')}</h3>
            <ul className="plain">
              {p.fit
                .filter((f) => f.position === p.position || f.proficiency >= FIT_SHOWN)
                .map((f) => (
                  <li key={f.position}>{t('player.fitRow', { pos: f.position, fit: f.proficiency, ovr: f.ovr })}</li>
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
          </section>
        </Sheet>
      )}

      {panel === 'growth' && (
        <Sheet title={t('team.growth')} onClose={() => setPanel(null)} className="cd-panel">
          {p.abilities.length > 0 && (
            <ul className="ds-rowcards ability-list">
              {p.abilities.map((a) => (
                <li key={a.id} className="ds-rowcard">
                  <span className="ds-rowcard-main">
                    <span>
                      <AbilityChip a={a} />{' '}
                      <span className="help">
                        {a.name}・{tk(`rarity.${a.rarity}`)}
                      </span>
                    </span>
                    <span>{a.description}</span>
                    {a.counters.length > 0 && (
                      <span className="help">
                        {t('player.counters')}：{a.counters.map((k) => t('player.counter', { name: k.nameJa, effect: k.effect })).join('、')}
                      </span>
                    )}
                  </span>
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
            <Picker
              label={t('player.knack.focus')}
              value={p.growth.knackFocus ?? ''}
              options={[{ id: '', label: t('player.knack.auto') }, ...p.growth.knackChoices.map((x) => ({ id: x.id, label: x.nameJa }))]}
              onChange={(v) => onKnackFocus(v || undefined)}
            />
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
        </Sheet>
      )}

      {panel === 'pairWords' && pairWords && p.character?.key && (
        <Sheet title={t('pairWords.heading')} onClose={() => setPanel(null)} className="cd-panel pair-sheet">
          <PairWordBook load={bookOf} />
        </Sheet>
      )}
      {panel === 'chemistry' && (
        <Sheet title={tk('player.tab.chemistry')} onClose={() => setPanel(null)} className="cd-panel">
          {p.chemistry.length === 0 ? (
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
          )}
        </Sheet>
      )}

      {panel === 'costume' && wardrobe && (
        <Sheet title={tk('player.tab.costume')} onClose={() => setPanel(null)} className="cd-panel">
          <Wardrobe api={wardrobe} />
        </Sheet>
      )}

      {panel === 'visual' && visual && (
        <Sheet title={tk('player.tab.visual')} onClose={() => setPanel(null)} className="cd-panel cd-visual">
          <VisualTab key={p.id} p={p} club={club} actions={visual} now={now} />
        </Sheet>
      )}
    </section>
  );
}
