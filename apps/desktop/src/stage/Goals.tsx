/**
 * The goals' band and screen (T19-01, ADR-025 A, docs/02 §17.1, docs/06 §4.0): a thin band on the
 * home with this season's and this week's progress; pressed, the goals in three tiers — today (the
 * assistant GM's recommendation, the home's main button), this week (the game and the practice's
 * focus), this season (the owner's goal, its progress and its reward).
 * @see docs/02_gdd.md §17.1
 */
import type { Recommendation } from '@etoile/core';
import type { GoalsView } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { tapProps } from '../ui/feel.ts';
import { Button } from '../ui/controls.tsx';
import { Sheet } from '../ui/Sheet.tsx';

/** The tiers counted in wins (「2/3勝」); the others are a berth or a title. */
const COUNTED = new Set(['WINS3', 'WINNING']);

/** The season's goal in a few words: 「今季 2/3勝」, 「今季 プレーオフ進出」, 「今季の目標 達成」. @see docs/02 §17.1 */
export function seasonWords(s: GoalsView['season']): string {
  if (s.met) return t('goal.band.met');
  return COUNTED.has(s.tier) ? t('goal.band.count', { current: s.current, target: s.target }) : t('goal.band.tier', { tier: t(`goal.tier.${s.tier}` as MessageKey) });
}

/** The week's game in a few words: 「今週 vs LYO」. */
export function weekWords(w: GoalsView['week']): string | undefined {
  return w.game ? t('goal.band.week', { team: w.game.opponent }) : undefined;
}

/** The band on top of the home. @see docs/06 §4.0 */
export function GoalBand({ goals, onOpen }: { goals: GoalsView; onOpen: () => void }) {
  const week = weekWords(goals.week);
  return (
    <button type="button" className={`home-goal${goals.season.met ? ' met' : ''}`} aria-label={t('goal.open')} {...tapProps({ onClick: onOpen })}>
      <span className="home-goal-season">
        {goals.season.met && <span aria-hidden="true">✓ </span>}
        {seasonWords(goals.season)}
      </span>
      {week && <span className="home-goal-week">{week}</span>}
    </button>
  );
}

/**
 * The goals' screen: today, this week, this season. Its one main button is today's recommendation.
 * @see docs/02 §17.1
 */
export function GoalsSheet({ goals, rec, recLabel, onRec, onClose }: { goals: GoalsView; rec: Recommendation; recLabel: string; onRec?: (() => void) | undefined; onClose: () => void }) {
  const s = goals.season;
  const w = goals.week;
  return (
    <Sheet title={t('goal.title')} onClose={onClose} className="goals-sheet">
      <section className="goal-row" aria-label={t('goal.today')}>
        <h3>{t('goal.today')}</h3>
        <p className="goal-main">{recLabel}</p>
        <p className="goal-sub">{t(`home.rec.why.${rec.reason}` as MessageKey)}</p>
        {onRec && (
          <Button variant="primary" onClick={onRec}>
            {t('goal.go')}
          </Button>
        )}
      </section>
      <section className="goal-row" aria-label={t('goal.week')}>
        <h3>{t('goal.week')}</h3>
        <p className="goal-main">
          {w.game
            ? w.game.days <= 0
              ? t('goal.week.today', { team: w.game.opponent, venue: t(w.game.home ? 'stage.home' : 'stage.away') })
              : t('goal.week.game', { team: w.game.opponent, venue: t(w.game.home ? 'stage.home' : 'stage.away'), days: w.game.days })
            : t('goal.week.none')}
        </p>
        {w.focus && <p className="goal-sub">{t('goal.week.focus', { unit: w.focus === 'AUTO' ? t('goal.week.auto') : t(`practice.unit.${w.focus}` as MessageKey) })}</p>}
      </section>
      <section className={`goal-row goal-season${s.met ? ' met' : ''}`} aria-label={t('goal.season')}>
        <h3>{t('goal.season')}</h3>
        <p className="goal-main">{t(`goal.tier.${s.tier}` as MessageKey)}</p>
        {COUNTED.has(s.tier) && (
          <div className="goal-bar" role="progressbar" aria-valuemin={0} aria-valuemax={s.target} aria-valuenow={Math.min(s.current, s.target)} aria-label={seasonWords(s)}>
            <span style={{ width: `${Math.round((100 * Math.min(s.current, s.target)) / Math.max(1, s.target))}%` }} />
          </div>
        )}
        <p className="goal-sub">{s.met ? t('goal.season.met') : s.out ? t('goal.season.out') : seasonWords(s)}</p>
        <p className="goal-reward">{t('goal.season.reward', { cash: s.reward.cashM, pop: s.reward.popularity })}</p>
      </section>
    </Sheet>
  );
}
