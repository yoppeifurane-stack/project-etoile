/**
 * Topics on screen (ADR-021, docs/06 §4.21, T15-02): the count and the way to the next, the sheet
 * when an action is short of them (「あと n 問」), and the short study of today's cards that comes
 * back to where the GM was. The short study also opens a locked scene (T15-03: three answers).
 * @see docs/06_ui_ux.md §4.21, docs/02_gdd.md §10.12
 */
import { useEffect, useState } from 'react';
import type { QueueCard, VocabItem } from '@etoile/learning';
import type { TopicAction, TopicState } from '@etoile/persistence';
import relationshipJson from '../../../../content/relationship.json';
import type { LearningApi } from './api.ts';
import { QuestionView, type Voice } from './Vocabulary.tsx';
import type { Said } from './Card.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { Button } from '../ui/controls.tsx';
import { Icon } from '../ui/icons/index.ts';
import { Loading } from '../ui/Loading.tsx';
import { t } from '../i18n/index.ts';

/** Each action's cost in topics (`content/relationship.json` `topicCosts`, docs/02 §10.12 の1). */
export const TOPIC_COSTS: Readonly<Record<TopicAction, number>> = relationshipJson.topicCosts;

/** The answers that open a locked scene or a letter (`relationship.json` `letters.answers`, T15-03). */
export const LETTER_ANSWERS: number = relationshipJson.letters.answers;

/**
 * Topics for a screen with actions (the stage, the player's page): what is held, and `need`, which
 * runs `go` when the action's cost is held or opens 「あと n 問」 (which runs `go` after the study).
 */
export interface TopicGate {
  readonly state: TopicState;
  readonly need: (action: TopicAction, go: () => void) => void;
}

/** The topics held and the way to the next (the home and the player's page). */
export function TopicCount({ topics, onOpen }: { topics: TopicState; onOpen?: () => void }) {
  const full = topics.held.length >= topics.cap;
  const toGo = topics.perTopic - topics.progress;
  const label = full ? t('topics.countFull', { n: topics.held.length }) : t('topics.count', { n: topics.held.length, rest: toGo });
  const body = (
    <>
      <Icon name="bubble" size={16} />
      <b className="big-num">{topics.held.length}</b>
      <span className="topic-bar" aria-hidden="true">
        <span style={{ width: `${full ? 100 : Math.round((topics.progress / topics.perTopic) * 100)}%` }} />
      </span>
    </>
  );
  return onOpen ? (
    <button type="button" className="topic-count home-tag" aria-label={label} onClick={onOpen}>
      {body}
    </button>
  ) : (
    <span className="topic-count home-tag" role="img" aria-label={label}>
      {body}
    </span>
  );
}

/** What the sheet can offer when a topic is short. */
export type ShortWay = 'STUDY' | 'ADD_NEW' | 'TOMORROW';

/**
 * The sheet of an action short of topics: 「あと n 問で行けます」, and the short study (today's
 * cards), five new cards for today, or 「明日また話題が増えます」.
 * @see docs/02 §10.12 の1
 */
export function TopicShortSheet({ toGo, way, onStudy, onAddNew, onClose }: { toGo: number; way: ShortWay; onStudy: () => void; onAddNew: () => void; onClose: () => void }) {
  return (
    <Sheet
      title={t('topics.shortTitle')}
      onClose={onClose}
      className="topic-short"
      footer={
        way === 'STUDY' ? (
          <Button variant="primary" big onClick={onStudy}>
            <Icon name="book" size={20} /> {t('topics.studyNow', { n: toGo })}
          </Button>
        ) : way === 'ADD_NEW' ? (
          <Button variant="primary" big onClick={onAddNew}>
            <Icon name="book" size={20} /> {t('topics.addNew')}
          </Button>
        ) : (
          <Button onClick={onClose}>{t('topics.close')}</Button>
        )
      }
    >
      <p className="topic-short-need">{t('topics.toGo', { n: toGo })}</p>
      {way === 'TOMORROW' && <p>{t('topics.tomorrow')}</p>}
      {way === 'ADD_NEW' && <p className="muted">{t('topics.noCards')}</p>}
    </Sheet>
  );
}

/**
 * The short study: today's cards until `count` graded right answers (`RIGHT`) or answers
 * (`ANSWERS`, a locked scene) are given, or the cards run out. `onDone(reached)` comes back.
 * Answers are scored and recorded as any session's (points and topics too, rule 9).
 */
export function QuickStudy({
  api,
  voice,
  goal,
  title,
  onDone,
  spot,
}: {
  api: LearningApi;
  voice: Voice;
  goal: { readonly kind: 'RIGHT' | 'ANSWERS'; readonly count: number };
  title: string;
  onDone: (reached: boolean) => void;
  /** A locked scene's place: its Paris words first in a practice (T15-06). */
  spot?: string;
}) {
  const [cards, setCards] = useState<{ queue: QueueCard[]; items: Map<string, VocabItem>; audio: boolean; capped: number; cap: number; said: ReadonlyMap<string, Said> } | null>(null);
  const [index, setIndex] = useState(0);
  const [got, setGot] = useState(0);
  useEffect(() => {
    void (async () => {
      const audio = await voice.available();
      const today = await api.today(audio);
      const items = new Map((await api.items()).map((x) => [x.id, x]));
      let queue = [...today.due, ...today.fresh];
      // A locked scene on a day with no card left (T15-03): a practice of the words last answered
      // right (no points, no topic); with none at all, nothing is asked and it opens.
      if (!queue.length && goal.kind === 'ANSWERS') {
        queue = await (spot ? api.practice(goal.count, spot) : api.practice(goal.count));
        if (!queue.length) return onDone(true);
      }
      const said = await api.pairLines().catch(() => new Map<string, Said>());
      setCards({ queue, items, audio, capped: today.capped, cap: today.cap, said });
    })().catch(() => onDone(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!cards) return <Loading text={t('learn.loading')} />;
  const card = cards.queue[index];
  const item = card ? cards.items.get(card.itemId) : undefined;
  if (!card || !item) {
    queueMicrotask(() => onDone(got >= goal.count));
    return null;
  }
  const left = Math.max(0, goal.count - got);
  return (
    <div className="quick-study" role="dialog" aria-label={title}>
      <p className="quick-study-head">
        <Icon name="bubble" size={18} /> {title} <b>{t('topics.left', { n: left })}</b>
      </p>
      <QuestionView
        key={`${card.cardId}:${index}`}
        card={card}
        item={item}
        pool={[...cards.items.values()]}
        progress={{ at: Math.min(goal.count, got + 1), of: goal.count }}
        dayPoints={cards.capped}
        cap={cards.cap}
        voice={cards.audio ? voice : null}
        time={undefined}
        autoNext={false}
        said={cards.said.get(card.itemId)}
        onPaused={() => undefined}
        onAnswer={(verdict, ms, text) => {
          if (goal.kind === 'ANSWERS' || verdict !== 'WRONG') setGot((g) => g + 1);
          return api.answer(card.cardId, verdict, ms, text);
        }}
        onNext={(outcome) => {
          if (outcome) setCards((c) => (c ? { ...c, capped: c.capped + outcome.earned } : c));
          const reached = got >= goal.count;
          if (reached) return onDone(true);
          setIndex((i) => i + 1);
        }}
        onQuit={() => onDone(got >= goal.count)}
      />
    </div>
  );
}
