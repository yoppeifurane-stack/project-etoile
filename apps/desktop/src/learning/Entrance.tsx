/**
 * The learning screen's entrance (ADR-016, T12-07, docs/06 §4.15): the French rank as a big badge
 * with the bar to the next step, today's goal bar, a big button for each form asked (today's cards,
 * the points' type, what they would bring) and the rank-up when a step is reached.
 * The motion stops with the reduced-motion setting (CSS).
 * @see docs/02_gdd.md §10.10, docs/06_ui_ux.md §4.15
 */
import { useEffect } from 'react';
import type { CourseOffer, DayGoal, FrenchRank, Mode, ModeOffer } from '@etoile/learning';
import { Button } from '../ui/controls.tsx';
import { Icon } from '../ui/icons/index.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { playSe } from '../stage/audio.ts';
import { POINT_ICON } from './Uses.tsx';
import { tapProps } from '../ui/feel.ts';

const tk = (k: string) => t(k as MessageKey);

/** The French rank: the step big, the words learned, and the bar to the next step. */
export function RankBadge({ rank }: { rank: FrenchRank }) {
  return (
    <section className="learn-rank" aria-label={t('learn.rank.heading')}>
      <span className={`learn-rank-badge cefr-${rank.cefr}`} aria-hidden="true">
        {rank.cefr}
      </span>
      <div className="learn-rank-body">
        <p className="learn-rank-title">
          {t('learn.rank.learned', { n: rank.learned })}
        </p>
        <span className="learn-meter" role="progressbar" aria-label={t('learn.rank.bar')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(rank.progress * 100)}>
          <span style={{ width: `${rank.progress * 100}%` }} />
        </span>
        <p className="learn-rank-next">{rank.next ? t('learn.rank.toNext', { cefr: rank.next.cefr, n: rank.toNext }) : t('learn.rank.top')}</p>
      </div>
    </section>
  );
}

/** Today's goal: answers done of every card of today. */
export function GoalBar({ goal }: { goal: DayGoal }) {
  const share = goal.target > 0 ? Math.min(1, goal.done / goal.target) : 0;
  return (
    <div className={`learn-goal${goal.met ? ' met' : ''}`}>
      <span className="learn-goal-label">
        <Icon name="finish" size={16} /> {goal.met ? t('learn.goal.met') : t('learn.goal.label', { done: goal.done, target: goal.target })}
      </span>
      <span className="learn-meter" role="progressbar" aria-label={t('learn.goal.bar')} aria-valuemin={0} aria-valuemax={goal.target} aria-valuenow={Math.min(goal.done, goal.target)}>
        <span style={{ width: `${share * 100}%` }} />
      </span>
    </div>
  );
}

/** A big button per form asked: its cards today and the points they would bring (one kind, T12-19). */
export function ModeButtons({ offers, onStart }: { offers: readonly ModeOffer[]; onStart: (mode: Mode) => void }) {
  return (
    <div className="learn-modes-big">
      {offers.map((o) => (
        <button key={o.mode} type="button" className="learn-mode-button" disabled={o.cards === 0} onClick={() => onStart(o.mode)}>
          <span className="learn-mode-name">{tk(`learn.mode.${o.mode}`)}</span>
          <span className="learn-mode-cards">{t('learn.offer.cards', { n: o.cards })}</span>
          <span className="learn-mode-points">
            <Icon name={POINT_ICON} size={16} /> {t('learn.offer.points', { n: o.points })}
          </span>
        </button>
      ))}
    </div>
  );
}

/** The rank-up: the new step big, a sound; closes by itself or with a tap. */
export function RankUp({ rank, onClose }: { rank: FrenchRank; onClose: () => void }) {
  useEffect(() => playSe('rankup'), []);
  return (
    <div className="learn-rankup" role="dialog" aria-modal="true" aria-label={t('learn.rank.up', { cefr: rank.cefr })}>
      <div className="learn-rankup-card">
        <p className="learn-rankup-title">{t('learn.rank.upTitle')}</p>
        <span className={`learn-rank-badge big cefr-${rank.cefr}`}>{rank.cefr}</span>
        <p>{t('learn.rank.up', { cefr: rank.cefr })}</p>
        <button type="button" className="primary" autoFocus {...tapProps({ onClick: onClose }, 'decide')}>
          {t('learn.rank.close')}
        </button>
      </div>
    </div>
  );
}

/**
 * The two courses of the start (T18-02, docs/06 §4.15): 3 and 10 minutes as big cards, each telling
 * what it would bring if every card were right (the points and topics of `courseOffers`, the
 * reward's own calculation). The recommended one is the main button (one per screen, rule 1).
 * @see docs/06_ui_ux.md §4.15
 */
export function Courses({ courses, onStart }: { courses: readonly CourseOffer[]; onStart: (c: CourseOffer) => void }) {
  return (
    <section className="learn-courses" aria-label={t('learn.courses')}>
      {courses.map((c) => (
        <Button
          key={c.id}
          variant={c.recommended ? 'primary' : 'secondary'}
          className={`learn-course${c.recommended ? ' recommended' : ''}`}
          disabled={c.cards === 0}
          aria-label={t(c.all ? 'learn.course.allLabel' : 'learn.course.label', { min: c.minutes, n: c.cards })}
          onClick={() => onStart(c)}
        >
          <span className="learn-course-head">
            <b className="learn-course-min">{c.all ? t('learn.course.all') : t('learn.course.title', { min: c.minutes })}</b>
            <span className="learn-course-cards">{t(c.all ? 'learn.course.allCards' : 'learn.course.cards', { n: c.cards, min: c.minutes })}</span>
          </span>
          <span className="learn-course-gain">
            <span className="ds-chip-static">
              <Icon name={POINT_ICON} size={16} /> {t('learn.course.points', { n: c.points })}
            </span>
            {c.topics > 0 && (
              <span className="ds-chip-static">
                <Icon name="bubble" size={16} /> {t('learn.course.topics', { n: c.topics })}
              </span>
            )}
          </span>
        </Button>
      ))}
    </section>
  );
}
