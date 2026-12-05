/**
 * An event on the stage (docs/02 §11.8, docs/06 §4.0, T6-09): the lines one by one in the dialogue
 * box, then the choices (or 「続ける」). The same box plays what came of it and the recollection.
 * @see docs/02_gdd.md §11.8
 */
import { useEffect, useState } from 'react';
import type { EventLine, EventOutcome, EventView } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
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
            { speaker: 'NARRATION', text: t('event.affinity', { name: x.name, points: x.points }) },
            ...(x.levelUp ? [{ speaker: 'NARRATION', text: t('event.levelUp', { name: x.name, level: x.level }) }] : []),
          ]
        : x.kind === 'KNACK'
          ? [
              {
                speaker: 'NARRATION',
                text:
                  x.levelUp || x.toNext === undefined
                    ? t('event.knack', { name: x.name, ability: x.ability ?? '', level: x.level })
                    : t('event.knackProgress', { name: x.name, ability: x.ability ?? '', level: x.level, rest: x.toNext }),
              },
            ]
          : x.kind === 'COSTUME'
            ? [{ speaker: 'NARRATION', text: t('event.costume', { name: x.name, outfit: x.ability ?? '' }) }]
          : x.kind === 'DATING'
            ? [{ speaker: 'NARRATION', text: t('event.dating', { name: x.name }) }]
          : [{ speaker: 'NARRATION', text: x.name ? t('event.morale', { name: x.name, points: x.points }) : t('event.moraleTeam', { points: x.points }) }],
    ),
  ];
}

export function EventPlayer({
  title,
  lines,
  choices,
  busy,
  onSpeaker,
  onChoose,
  onClose,
}: {
  title?: string;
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
  const key = lines.map((l) => l.text).join('\n');
  useEffect(() => setI(0), [key]);
  const line = lines[Math.min(i, lines.length - 1)];
  useEffect(() => onSpeaker?.(line?.speaker), [line?.speaker, onSpeaker]);
  const done = i >= lines.length - 1;
  const speaker = line?.speaker === 'GM' ? t('event.gm') : line?.speaker === 'NARRATION' ? '' : (line?.name ?? '');
  const press = (f: () => void) => () => {
    playSe('click');
    f();
  };
  return (
    <div className="stage-dialogue event-dialogue" role="log" aria-label={title ?? t('event.heading')}>
      {title && <p className="event-title muted">{title}</p>}
      {speaker && <p className="event-speaker">{speaker}</p>}
      <p className={line?.speaker === 'NARRATION' ? 'event-narration' : undefined}>{line?.text}</p>
      <div className="choices">
        {!done ? (
          <button type="button" onClick={press(() => setI(i + 1))}>
            {t('event.next')} ▼
          </button>
        ) : choices && onChoose ? (
          choices.length > 0 ? (
            choices.map((c) => (
              <button key={c.id} type="button" disabled={busy} onClick={press(() => onChoose(c.id))}>
                ▶ {c.text}
              </button>
            ))
          ) : (
            <button type="button" disabled={busy} onClick={press(() => onChoose())}>
              {t('event.continue')}
            </button>
          )
        ) : (
          onClose && (
            <button type="button" disabled={busy} onClick={press(onClose)}>
              {t('event.close')}
            </button>
          )
        )}
      </div>
    </div>
  );
}
