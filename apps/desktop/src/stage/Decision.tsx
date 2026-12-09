/**
 * Decision cards (T21-06, docs/02 §17.6, docs/06 §4.0): a tag on the home when a decision waits;
 * pressed, three choices, each with what comes of it (きまり2: the salary, the cap space, the
 * team's ranks, the affinity, her morale, her answer — from the same functions as the action).
 * @see docs/02_gdd.md §17.6
 */
import { useState } from 'react';
import type { ClubRef, DecisionCard, DecisionChoice, DecisionChoiceId, DecisionResult } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { tapProps } from '../ui/feel.ts';
import { Button } from '../ui/controls.tsx';
import { ChoiceButton, FaceRing, type Effect } from '../ui/game.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { PlayerPicture } from '../players/Portrait.tsx';

const money = (m: number) => t('contracts.money', { m: m.toFixed(1) });
const signed = (n: number) => (n > 0 ? `＋${n}` : `−${Math.abs(n)}`);

/** A choice's marks (きまり2, きまり6): money, the ranks, the heart, the morale. @see docs/06 §3.3 */
export function choiceEffects(c: DecisionChoice): Effect[] {
  const out: Effect[] = [];
  if (c.salary !== undefined) out.push({ kind: 'money', text: t('decision.salary', { m: money(c.salary), years: c.years ?? 1 }) });
  out.push({ kind: 'money', text: t('decision.space', { m: money(c.space) }) });
  for (const d of c.team) out.push({ kind: 'skill', text: `${t(`home.rank.${d.rank}` as MessageKey)}${signed(d.delta)}` });
  if (c.affinity !== 0) out.push({ kind: 'bond', text: signed(c.affinity) });
  if (c.morale !== 0) out.push({ kind: 'morale', text: signed(c.morale) });
  return out;
}

/** Her answer to a choice, in a few words (none for letting her go). */
export function answerWords(c: Pick<DecisionChoice, 'answer' | 'counter'>): string | undefined {
  if (!c.answer) return undefined;
  return c.answer === 'COUNTER' ? t('decision.answer.COUNTER', { m: money(c.counter ?? 0) }) : t(`decision.answer.${c.answer}` as MessageKey);
}

/** The home's tag: 「〇〇の契約、どうする？」. */
export function DecisionTag({ card, onOpen }: { card: DecisionCard; onOpen: () => void }) {
  return (
    <button type="button" className="home-tag home-decision" {...tapProps({ onClick: onOpen })}>
      {t('decision.tag', { name: card.name })}
      {card.more > 0 && <span className="home-decision-more">{t('decision.more', { n: card.more })}</span>}
    </button>
  );
}

/** The card: her face and ask, three choices; after one, what came of it. @see docs/02 §17.6 */
export function DecisionSheet({
  card,
  club,
  busy,
  onDecide,
  onClose,
}: {
  card: DecisionCard;
  club: Pick<ClubRef, 'colors'>;
  busy: boolean;
  onDecide: (playerId: number, choice: DecisionChoiceId) => Promise<DecisionResult>;
  /** Closed: the home reloads (the next card, if one waits, shows as its tag). */
  onClose: () => void;
}) {
  const [done, setDone] = useState<{ readonly choice: DecisionChoice; readonly result: DecisionResult } | null>(null);
  const [working, setWorking] = useState(false);
  const choose = (c: DecisionChoice) => {
    setWorking(true);
    void onDecide(card.playerId, c.id)
      .then((result) => setDone({ choice: c, result }), () => undefined)
      .finally(() => setWorking(false));
  };
  const r = done?.result;
  const said = r?.answer ? t(`decision.result.${r.answer}` as MessageKey, { name: card.name, m: money(r.counter ?? 0) }) : undefined;
  return (
    <Sheet
      title={t('decision.title')}
      onClose={onClose}
      className="decision-sheet"
      footer={
        done ? (
          <Button variant="primary" onClick={onClose}>
            {t('decision.close')}
          </Button>
        ) : undefined
      }
    >
      <div className="decision-who">
        {card.face && (
          <FaceRing main size={56}>
            <PlayerPicture p={card.face} slot="ICON" club={club} size={52} />
          </FaceRing>
        )}
        <div>
          <p className="decision-name">{card.name}</p>
          <p className="decision-meta ds-num">
            {card.position} · {t('team.age', { n: card.age })} · OVR {card.ovr}
          </p>
          <p className="decision-ask">{t('decision.ask', { m: money(card.ask) })}</p>
        </div>
      </div>
      {done ? (
        <p className="decision-result" role="status">
          {said ?? t(`decision.done.${done.choice.id}` as MessageKey, { name: card.name })}
          {done.result.answer === 'COUNTER' && <span className="decision-hint"> {t('decision.counterHint')}</span>}
        </p>
      ) : (
        <div className="decision-choices">
          {card.choices.map((c) => (
            <ChoiceButton key={c.id} effects={choiceEffects(c)} disabled={busy || working || c.blocked !== undefined} onClick={() => choose(c)}>
              <span className="decision-choice-title">{t(`decision.choice.${c.id}` as MessageKey)}</span>
              {c.blocked ? (
                <span className="decision-choice-answer">{t(`decision.blocked.${c.blocked}` as MessageKey)}</span>
              ) : (
                answerWords(c) && <span className="decision-choice-answer">{answerWords(c)}</span>
              )}
            </ChoiceButton>
          ))}
        </div>
      )}
    </Sheet>
  );
}
