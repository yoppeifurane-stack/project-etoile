/**
 * An event on the stage (docs/02 §11.8, docs/06 §4.0, T6-09): the lines one by one in the dialogue
 * box, then the choices (or 「続ける」). The same box plays what came of it and the recollection.
 * @see docs/02_gdd.md §11.8
 */
import { useEffect, useRef, useState } from 'react';
import { KEY_LAYER, choiceButtons, stepKeys, useKeyLayer } from '../a11y/keys.ts';
import { useTapAnywhere } from '../ui/tapAnywhere.ts';
import type { ChoiceEffect, EventLine, EventOutcome, EventView } from '../ipc/protocol.ts';
import { Icon } from '../ui/icons/index.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { Button } from '../ui/controls.tsx';
import { ChoiceButton, GoldMark, NameTag, type Effect } from '../ui/game.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { playSe } from './audio.ts';

/** Who stands on the stage for a line: the speaker, else cast role A. */
export function eventFigure(event: Pick<EventView, 'cast'>, speaker: string | undefined): EventView['cast'][string] | undefined {
  return (speaker !== undefined ? event.cast[speaker] : undefined) ?? event.cast['A'] ?? Object.values(event.cast)[0];
}

/** What came of a choice, as lines of narration. */
export function outcomeLines(o: EventOutcome): EventLine[] {
  return [
    ...o.reply,
    ...o.lines.flatMap((x): EventLine[] =>
      x.kind === 'AFFINITY'
        ? [
            { speaker: 'NARRATION', text: t('event.affinity', { name: x.name, points: x.points }), ...(x.points > 0 ? { reward: 'heart' as const } : {}) },
            ...(x.levelUp ? [{ speaker: 'NARRATION', text: t('event.levelUp', { name: x.name, level: x.level }), reward: 'star' as const }] : []),
          ]
        : x.kind === 'KNACK'
          ? [
              {
                speaker: 'NARRATION',
                reward: x.levelUp ? ('star' as const) : ('up' as const),
                text:
                  x.levelUp || x.toNext === undefined
                    ? t('event.knack', { name: x.name, ability: x.ability ?? '', level: x.level })
                    : t('event.knackProgress', { name: x.name, ability: x.ability ?? '', level: x.level, rest: x.toNext }),
              },
            ]
          : x.kind === 'COSTUME'
            ? [{ speaker: 'NARRATION', text: t('event.costume', { name: x.name, outfit: x.ability ?? '' }), reward: 'sparkle' as const }]
          : x.kind === 'DATING'
            ? [{ speaker: 'NARRATION', text: t('event.dating', { name: x.name }), reward: 'heart' as const }]
          : [
              {
                speaker: 'NARRATION',
                text: x.name ? t('event.morale', { name: x.name, points: x.points }) : t('event.moraleTeam', { points: x.points }),
                ...(x.points > 0 ? { reward: 'up' as const } : {}),
              },
            ],
    ),
  ];
}

/** A choice's marks (T12-15): affinity a heart, morale a smile, a knack or an outfit the rise mark; the size in a word. */
export function effectMarks(effects: readonly ChoiceEffect[] | undefined): Effect[] {
  return (effects ?? []).map((x) => ({
    kind: x.type === 'AFFINITY' || x.type === 'DATING' ? 'bond' : x.type === 'MORALE' ? 'morale' : 'skill',
    text: x.size ? t(`event.size.${x.size}` as MessageKey) : t(`event.effect.${x.type}` as MessageKey),
  }));
}

/** The time a line stays with 「オート」 on (ms). */
export const AUTO_MS = 2400;

export function EventPlayer({
  title,
  episode,
  letter,
  lines,
  choices,
  busy,
  onSpeaker,
  onChoose,
  onClose,
}: {
  title?: string;
  /** A character's story: 「第3話」 in gold before the title. */
  episode?: number;
  /** Read from a letter (T15-03): one line says its effects are a step smaller. */
  letter?: boolean;
  lines: readonly EventLine[];
  /** With choices (or an empty list: 「続ける」), the last line asks; without, it closes. */
  choices?: EventView['choices'];
  busy: boolean;
  /** The speaker of the line shown (a string, so a parent's state settles). */
  onSpeaker?: (speaker: string | undefined) => void;
  onChoose?: (choice?: string) => void;
  onClose?: () => void;
}) {
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(false);
  const [log, setLog] = useState(false);
  const key = lines.map((l) => l.text).join('\n');
  useEffect(() => setI(0), [key]);
  const line = lines[Math.min(i, lines.length - 1)];
  useEffect(() => onSpeaker?.(line?.speaker), [line?.speaker, onSpeaker]);
  const done = i >= lines.length - 1;
  // 「オート」: the lines go on by themselves up to the choices.
  useEffect(() => {
    if (!auto || done || log) return;
    const id = setTimeout(() => setI((n) => n + 1), AUTO_MS);
    return () => clearTimeout(id);
  }, [auto, done, i, log]);
  const nameOf = (l: EventLine | undefined) => (l?.speaker === 'GM' ? t('event.gm') : l?.speaker === 'NARRATION' ? '' : (l?.name ?? ''));
  const speaker = nameOf(line);
  const press = (f: () => void) => () => {
    playSe('click');
    f();
  };
  // Enter/Space for the next line, 「続ける」 or 「閉じる」; the numbers or ↑↓ for a choice (T9-07).
  const box = useRef<HTMLDivElement>(null);
  const asking = done && !!choices && !!onChoose && choices.length > 0;
  const next = !done ? () => setI(i + 1) : choices && onChoose ? (choices.length > 0 ? undefined : () => onChoose()) : onClose;
  // A tap anywhere but on a pressable part reads on (T12-17); the ▼ stays as the mark.
  useTapAnywhere(!done && !log, () => setI((n) => Math.min(n + 1, lines.length - 1)), i);
  useKeyLayer(KEY_LAYER.dialogue, (e) => {
    if (log) return 'pass';
    if (busy && done) return e.key === 'Enter' || e.key === ' ' || /^[1-9]$/.test(e.key) ? 'taken' : 'pass';
    return stepKeys(e, box.current, {
      next: next && press(next),
      choices: asking ? choiceButtons(box.current?.querySelector('.event-choices') as HTMLElement | null) : undefined,
    });
  });
  return (
    <div ref={box} className="stage-dialogue event-dialogue" role="log" aria-label={title ?? t('event.heading')}>
      <div className="event-top">
        {title ? (
          <p className="event-titletag">
            {episode !== undefined && <GoldMark className="event-episode">{t('event.episode', { n: episode })}</GoldMark>}
            <span className="event-title">{title}</span>
            {letter && <span className="event-letter">{t('letters.smaller')}</span>}
          </p>
        ) : (
          <span />
        )}
        <span className="event-tools">
          <button type="button" className="ds-picker-round" aria-label={t('event.log')} onClick={() => setLog(true)}>
            <Icon name="log" size={20} />
          </button>
          <button type="button" className="ds-picker-round" aria-label={t('event.auto')} aria-pressed={auto} onClick={() => setAuto(!auto)}>
            <Icon name="auto" size={20} />
          </button>
        </span>
      </div>
      {asking && (
        <div className="choices event-choices">
          {choices.map((c) => (
            <ChoiceButton key={c.id} effects={effectMarks(c.effects)} disabled={busy} onClick={press(() => onChoose(c.id))}>
              {c.text}
            </ChoiceButton>
          ))}
        </div>
      )}
      <div className="event-talk">
        {speaker && <NameTag name={speaker} className="event-speaker" />}
        <div className={`ds-bubble event-bubble${speaker ? ' named' : ''}`}>
          {/* What came of it as a reward (T11-11): its mark, a little pop, gold. */}
          {line?.reward ? (
            <p key={i} className="event-reward" role="status">
              <span className={`event-reward-mark ${line.reward}`} aria-hidden="true">
                <Icon name={line.reward} size={22} />
              </span>
              {line.text}
            </p>
          ) : (
            <p className={line?.speaker === 'NARRATION' ? 'event-narration' : undefined}>{line?.text}</p>
          )}
          {!asking && (
            <div className="choices event-next">
              {!done ? (
                <button type="button" className="event-more" aria-label={t('event.next')} onClick={press(() => setI(i + 1))}>
                  <span aria-hidden="true">▼</span>
                </button>
              ) : choices && onChoose ? (
                <Button variant="primary" disabled={busy} onClick={press(() => onChoose())}>
                  {t('event.continue')}
                </Button>
              ) : (
                onClose && (
                  <Button variant="primary" disabled={busy} onClick={press(onClose)}>
                    {t('event.close')}
                  </Button>
                )
              )}
            </div>
          )}
        </div>
      </div>
      {log && (
        <Sheet title={t('event.log')} onClose={() => setLog(false)} className="event-log">
          <ol className="event-log-list">
            {lines.slice(0, i + 1).map((l, k) => (
              <li key={k} className={l.speaker === 'NARRATION' ? 'event-narration' : undefined}>
                {nameOf(l) && <b>{nameOf(l)}</b>}
                <span>{l.text}</span>
              </li>
            ))}
          </ol>
        </Sheet>
      )}
    </div>
  );
}
