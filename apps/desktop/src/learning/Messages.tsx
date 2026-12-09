/**
 * Messages while studying (T15-04, docs/06 §4.15, docs/02 §10.12 の3): every `every` answers of a
 * session a chance of a message from a main of the open save, at most `perSession`. Her French and
 * three replies; the translation and her answer after the reply. Some are read aloud (a voice
 * message) when there is a voice. A right reply to an invite makes a promise (the home's card).
 * @see docs/02_gdd.md §10.12 の3, docs/06_ui_ux.md §4.15
 */
import { useEffect, useState } from 'react';
import type { MessageAnswer, MessageView, PromiseView } from '../ipc/protocol.ts';
import { Button } from '../ui/controls.tsx';
import { Icon } from '../ui/icons/index.ts';
import { t } from '../i18n/index.ts';
import learningJson from '../../../../content/learning.json';

/** The session's numbers (`learning.json` `messages`). */
export const MESSAGE_NUMBERS: { readonly every: number; readonly chance: number; readonly perSession: number; readonly voiceShare: number } = learningJson.messages;

/** The numbers in use: the content's, or the development server's for the layout check (T15-04). */
let numbers = MESSAGE_NUMBERS;
/** A message after every answer (`on`), for the layout check's screenshots; the development server only. */
export function devMessagesNow(on: boolean): void {
  numbers = on ? { ...MESSAGE_NUMBERS, every: 1, chance: 1 } : MESSAGE_NUMBERS;
}

/** What the learning screen asks of the open save. */
export interface MessagesApi {
  /** The message `n` of this slot (none: nobody to send one, or none open). */
  readonly draw: (n: number) => Promise<MessageView | null>;
  readonly answer: (id: number, reply: number) => Promise<MessageAnswer>;
}

/** A share in [0, 1) of a text (FNV-1a, then mixed): the session's own rolls, the same for the same key. */
export function shareOf(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // The final mix (murmur3's): short keys that differ in one letter spread over the range.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 0x100000000;
}

/**
 * Whether a message comes after this answer: every `every` answers, by the chance, while fewer
 * than `perSession` came in the session.
 */
export function messageDue(sessionKey: string, answered: number, shown: number, n = numbers): boolean {
  if (answered <= 0 || answered % n.every !== 0 || shown >= n.perSession) return false;
  return shareOf(`${sessionKey}:${answered}`) < n.chance;
}

/** A message read aloud: by the device's voice, some of them. */
export const voiced = (id: number, n = MESSAGE_NUMBERS) => shareOf(`voice:${id}`) < n.voiceShare;

export function MessageCard({
  message,
  speak,
  onAnswer,
  onDone,
}: {
  message: MessageView;
  /** Reads it aloud (a voice message); null: shown as text. */
  speak: ((text: string) => Promise<void>) | null;
  onAnswer: (reply: number) => Promise<MessageAnswer>;
  onDone: () => void;
}) {
  const [answer, setAnswer] = useState<MessageAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(speak === null);
  useEffect(() => {
    if (speak) void speak(message.text).catch(() => setShown(true));
    // Read once as it arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message.id]);
  const name = message.from.name;
  return (
    <section className="message-card" aria-label={t('messages.from', { name })}>
      <header className="message-head">
        <Icon name="mail" size={18} /> <strong>{t('messages.from', { name })}</strong>
        {message.invite && <span className="message-tag">{t('messages.invite')}</span>}
      </header>
      <div className="message-bubble" lang="fr" data-content="">
        {speak && (
          <button type="button" className="message-voice" onClick={() => void speak(message.text).catch(() => setShown(true))} aria-label={t('messages.play')}>
            <Icon name="speaker" size={18} /> {t('messages.voice')}
          </button>
        )}
        {shown ? <p>{message.text}</p> : (
          <button type="button" className="message-show" onClick={() => setShown(true)}>
            {t('messages.showText')}
          </button>
        )}
      </div>
      {!answer ? (
        <div className="message-replies" role="group" aria-label={t('messages.reply')}>
          {message.replies.map((r) => (
            <Button
              key={r.index}
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void onAnswer(r.index)
                  .then(setAnswer)
                  .finally(() => setBusy(false));
              }}
            >
              <span lang="fr">{r.text}</span>
            </Button>
          ))}
        </div>
      ) : (
        <div className={`message-result ${answer.right ? 'right' : 'wrong'}`} role="status">
          <p className="muted" data-content="">{t('messages.translation', { text: answer.translation })}</p>
          {!answer.right && <p className="muted" lang="fr" data-content="">{t('messages.fits', { text: answer.rightText })}</p>}
          <p className="message-reaction" data-dialogue="">
            <strong>{name}</strong>：{answer.reaction}
          </p>
          {answer.lines.map((l, i) => (
            <p key={i} className="message-affinity">
              <Icon name="heart" size={16} /> {t('messages.affinity', { name: l.name, n: l.points })}
            </p>
          ))}
          {answer.promise && (
            <p className="message-promise">
              <Icon name="calendar" size={16} /> {t('messages.promised', { place: answer.promise.targetName, days: answer.promise.daysLeft })}
            </p>
          )}
          <Button variant="primary" onClick={onDone}>
            {t('messages.back')}
          </Button>
        </div>
      )}
    </section>
  );
}

/** The home's promises (T15-04): each goes without topics in an action slot. */
export function PromiseCards({ promises, canGo, onGo }: { promises: readonly PromiseView[]; canGo: boolean; onGo: (p: PromiseView) => void }) {
  if (!promises.length) return null;
  return (
    <ul className="promise-cards" aria-label={t('promises.heading')}>
      {promises.map((p) => (
        <li key={p.id} className="promise-card">
          <Icon name="calendar" size={18} />
          <span className="promise-text">
            {t('promises.with', { name: p.with.name, place: p.targetName })}
            <span className="muted"> {p.daysLeft === 0 ? t('promises.lastDay') : t('promises.daysLeft', { n: p.daysLeft })}</span>
            {p.hurt && <span className="muted"> {t('promises.hurt')}</span>}
          </span>
          <Button variant="secondary" disabled={!canGo || p.hurt === true} onClick={() => onGo(p)}>
            {t('promises.go')}
          </Button>
        </li>
      ))}
    </ul>
  );
}
