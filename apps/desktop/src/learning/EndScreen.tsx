/**
 * The end of a session (T9-05, docs/06 §4.15): the partner smiling with her closing line, the right
 * answers and the time, the session's words (a tap reads one), the points by kind with one or two
 * uses to suggest, the affinity, tomorrow's reviews, and five more minutes.
 * @see docs/06_ui_ux.md §4.15
 */
import { useRef, useState } from 'react';
import { Ceremony } from '../ui/Ceremony.tsx';
import type { PartnerLine } from '@etoile/content';
import { KeyNext } from '../a11y/KeyNext.tsx';
import { withArticle, type VocabItem } from '@etoile/learning';
import type { EventOutcome } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { fmt } from './Card.tsx';
import { CountUp } from '../ui/CountUp.tsx';
import { Button } from '../ui/controls.tsx';
import { Icon } from '../ui/icons/index.ts';
import type { PartnerApi } from './Partner.tsx';
import { PartnerStage } from './PartnerStage.tsx';
import type { PartnerSize } from './partnerTalk.ts';
import type { SessionSummary, UseSuggestion } from './endSummary.ts';
import { POINT_ICON } from './Uses.tsx';

const tk = (k: string) => t(k as MessageKey);

/** The end of a learning session. @see docs/06_ui_ux.md §4.15 */
export function EndScreen({
  summary,
  earned,
  items,
  suggestions,
  tomorrow,
  partner,
  line,
  example,
  bond,
  onSpeak,
  onMore,
  onUse,
  onBack,
  size = 'large',
  balance,
  topics,
  day,
}: {
  summary: SessionSummary;
  /** The points the session earned (one kind since T12-19). */
  earned: number;
  items: ReadonlyMap<string, VocabItem>;
  suggestions: readonly UseSuggestion[];
  /** Tomorrow's reviews (undefined while it is counted). */
  tomorrow: number | undefined;
  partner: PartnerApi | undefined;
  /** Her closing line (none when the lines are off). */
  line: PartnerLine | null;
  /** Her example with a word of the session (T6-14). */
  example: { readonly text: string; readonly speak?: string } | undefined;
  bond: EventOutcome | undefined;
  /** Reading French aloud, when there is a voice. */
  onSpeak: ((text: string) => void) | null;
  onMore: () => void;
  onUse: (() => void) | undefined;
  onBack: () => void;
  /** 「パートナーの大きさ」 (T10-06). */
  size?: PartnerSize;
  /** The points held now (the session's flew into it, T18-02); unknown: no balance tile. */
  balance?: number | undefined;
  /** Topics made by the session, before → after (the medium band, T18-02). */
  topics?: { readonly from: number; readonly to: number } | null | undefined;
  /**
   * A study day (T23-03): cards were graded in the screen. `can`: in an action slot, the primary
   * 「今日はここまで」 ends the day; else one line says the time does not move.
   */
  day?: { readonly can: boolean; readonly onEnd: () => void } | undefined;
}) {
  const ends = Boolean(day?.can);
  const [band, setBand] = useState(true);
  const box = useRef<HTMLElement>(null);
  const words = summary.words.map((id) => items.get(id)).filter((w): w is VocabItem => w !== undefined);
  return (
    <div className={`learn-session learn-end size-${size}${partner?.data.partner && (size !== 'none' || line) ? '' : ' solo'}`}>
      <div className="learn-main">
        <section ref={box} className="learn-end-body" aria-label={t('learn.end.heading')}>
          <KeyNext box={box} onNext={ends ? day!.onEnd : onBack} />
          <h3>{t('learn.end.heading')}</h3>
          <p className="learn-end-stats">
            <span>{t('learn.end.accuracy', { n: summary.accuracy, right: summary.right, of: summary.answered })}</span>
            <span>{t('learn.end.time', { m: summary.minutes, s: summary.seconds })}</span>
          </p>
          {/* The points earned, big, counting up (T11-05): what the session brought, felt. */}
          <ul className="learn-end-points">
            <li className={`point-tile ${earned > 0 ? 'gain' : 'none'}`} aria-label={t('learn.end.points', { n: fmt(earned) })}>
              <span className="point-kind" aria-hidden="true">
                <Icon name={POINT_ICON} size={18} /> {t('learn.points')}
              </span>
              <b className="big-num" aria-hidden="true">
                +<CountUp to={earned} format={fmt} />
              </b>
              {/* The session's points fly to the balance (the medium tier, T18-02). */}
              {earned > 0 && balance !== undefined && (
                <span className="learn-fly" aria-hidden="true">
                  +{fmt(earned)}
                </span>
              )}
            </li>
            {balance !== undefined && (
              <li className="point-tile balance" aria-label={`${t('learn.end.balance')} ${fmt(balance)}`}>
                <span className="point-kind" aria-hidden="true">
                  <Icon name={POINT_ICON} size={18} /> {t('learn.end.balance')}
                </span>
                <b className="big-num" aria-hidden="true">
                  <CountUp from={Math.max(0, balance - earned)} to={balance} tier="MEDIUM" format={fmt} />
                </b>
              </li>
            )}
          </ul>
          {topics && band && <Ceremony event="topic_gain" title={t('learn.topicBand')} from={topics.from} to={topics.to} onClose={() => setBand(false)} />}
          {example && (
            <p className="learn-end-example">
              {example.text}
              {onSpeak && example.speak && (
                <button type="button" className="learn-speak" onClick={() => onSpeak(example.speak!)} aria-label={t('partner.read')}>
                  <Icon name="speaker" size={20} />
                </button>
              )}
            </p>
          )}
          {bond?.lines.map((l, i) => (
            <p key={i} className="learn-end-bond" role="status">
              {t('partner.affinity', { name: l.name, n: l.points })}
              {l.levelUp ? ` ${t('partner.levelUp', { n: l.level })}` : ''}
            </p>
          ))}
          {words.length > 0 && (
            <>
              <h4>{t('learn.end.words')}</h4>
              <ul className="learn-end-words">
                {words.map((w) => (
                  <li key={w.id}>
                    {onSpeak ? (
                      <button type="button" onClick={() => onSpeak(withArticle(w))} aria-label={t('learn.end.hear', { w: withArticle(w) })}>
                        <span lang="fr">{withArticle(w)}</span>
                        <Icon name="speaker" size={18} />
                      </button>
                    ) : (
                      <span lang="fr" className="learn-end-word">
                        {withArticle(w)}
                      </span>
                    )}
                    <span className="learn-end-meaning">{w.meanings[0]}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {suggestions.length > 0 && (
            <>
              <h4>{t('learn.end.suggest')}</h4>
              <ul className="learn-end-suggest">
                {suggestions.map((s) => (
                  <li key={s.action}>{t('learn.end.suggestUse', { name: tk(`uses.${s.action}.name`), cost: s.cost })}</li>
                ))}
              </ul>
            </>
          )}
          <p>{tomorrow === undefined ? '…' : t('learn.end.tomorrow', { n: tomorrow })}</p>
          {day && !day.can && <p className="learn-end-noday">{t('learn.end.noDay')}</p>}
          <div className="learn-end-actions">
            {/* The main step at the foot (T11-05): the study day's end (T23-03), else use the points
                just earned, else back to the start. One primary button. */}
            {ends ? (
              <>
                <Button variant="primary" big chevron className="main-action learn-day-end" onClick={day!.onEnd}>
                  {t('learn.end.dayEnd')}
                </Button>
                <Button variant="secondary" className="learn-more" onClick={onMore}>
                  {t('learn.end.goOn')}
                </Button>
                {onUse && <Button onClick={onUse}>{t('learn.end.use')}</Button>}
              </>
            ) : (
              <>
                {onUse && (
                  <Button variant="primary" big chevron className="main-action" onClick={onUse}>
                    {t('learn.end.use')}
                  </Button>
                )}
                <Button variant="secondary" className="learn-more" onClick={onMore}>
                  {t('learn.end.more')}
                </Button>
                {onUse ? (
                  <Button onClick={onBack}>{t('learn.end.back')}</Button>
                ) : (
                  <Button variant="primary" big chevron className="main-action" onClick={onBack}>
                    {t('learn.end.back')}
                  </Button>
                )}
              </>
            )}
          </div>
        </section>
      </div>
      {partner?.data.partner && <PartnerStage data={partner.data} club={partner.club} face="SMILE" line={line} size={size} />}
    </div>
  );
}
