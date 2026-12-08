/**
 * ふたりきりの勉強会 (ADR-023, docs/02 §10.13, docs/06 §4.15, T17-03): the entrance (the 16 mains,
 * with their faces and photo counts; no affinity gate), and the session — the same cards, spacing,
 * scoring and number as today's study, shown over her study photos. Three acts by thirds of the
 * cards (tiers 1, 2, 3, capped by the fan-service setting); a new photo every 3 right answers (a white
 * flash) and a slow zoom between; the toast, the last photo (tier 4) full screen, her closing line and
 * a fade to black. 「やめる」 skips the toast and the last photo; the answers given count. No points or
 * affinity of its own (rule 9); the session's messages are not drawn here.
 * @see docs/02_gdd.md §10.13, docs/06_ui_ux.md §4.15, docs/11_art_pipeline.md §13
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { pickStudyPhoto, studyCandidates, studyLine, type StudyCandidate } from '@etoile/core';
import type { StudyScene } from '@etoile/content';
import { withArticle, type QueueCard, type VocabItem } from '@etoile/learning';
import type { ClubRef, StudyData } from '../ipc/protocol.ts';
import { useArt, type ArtLibrary } from '../art/library.ts';
import { StagePicture } from '../stage/Stage.tsx';
import { t } from '../i18n/index.ts';
import { Button } from '../ui/controls.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { Loading } from '../ui/Loading.tsx';
import { usePortrait } from '../ui/media.ts';
import { useOneScreen } from '../ui/PagedFlow.tsx';
import { QuestionView, type Voice } from './Vocabulary.tsx';
import type { LearningApi } from './api.ts';
import type { Said } from './Card.tsx';
import { FLOW_START, afterStudyAnswer, type StudyFlow } from './studyFlow.ts';

/** What the learning screen asks of the open save for studying together. */
export interface StudyApi {
  /** The settings' cap, the 16 mains, and the one named (`character`). */
  load(character?: string): Promise<StudyData>;
  readonly club: Pick<ClubRef, 'colors'>;
}

/** A hash that names no photo: a ledger's "seen" reset without marking one (docs/11 §13). */
const NO_PHOTO = '0'.repeat(64);

/** How many study sessions began today (the photos' display stream, docs/11 §13). */
function nextRound(date: string): number {
  const key = 'etoile.study.round';
  try {
    const was = JSON.parse(localStorage.getItem(key) ?? 'null') as { date?: string; n?: number } | null;
    const n = was?.date === date ? (was.n ?? 0) + 1 : 1;
    localStorage.setItem(key, JSON.stringify({ date, n }));
    return n;
  } catch {
    return 1;
  }
}

/** Her photos as candidates (her study photos and her scene photos counted in their places' tiers). */
async function candidatesOf(lib: ArtLibrary, key: string): Promise<StudyCandidate[]> {
  const [study, scenes] = await Promise.all([lib.studyPhotos().catch(() => []), lib.scenes().catch(() => [])]);
  return studyCandidates(
    study.filter((p) => p.contentKey === key),
    scenes.filter((p) => p.contentKey === key),
  );
}

/** How many of her photos the setting shows (the entrance's cards). */
export function shownCount(c: readonly StudyCandidate[], cap: number): number {
  return c.filter((x) => x.tier <= cap).length;
}

/** The photo on screen. */
interface Shown {
  readonly kind: 'PHOTO' | 'COSTUME' | 'BASE';
  readonly hash?: string;
  readonly url?: string;
  /** Not seen before (the last photo's NEW). */
  readonly fresh?: boolean;
}

/** The section is one screen while this is shown (no pages). */
function OneScreen() {
  useOneScreen();
  return null;
}

/**
 * The entrance (docs/06 §4.15): the 16 mains' cards (face, name, photo count), any of them, any
 * time. Closed with a line at fan service 0 or the 「最小」 display.
 */
export function StudyEntrance({ data, club, onPick }: { data: StudyData; club: Pick<ClubRef, 'colors'>; onPick: (key: string) => void }) {
  const lib = useArt();
  const [counts, setCounts] = useState<ReadonlyMap<string, number>>(new Map());
  useEffect(() => {
    let live = true;
    void (async () => {
      const m = new Map<string, number>();
      for (const c of data.characters) m.set(c.key, shownCount(await candidatesOf(lib, c.key), data.cap));
      if (live) setCounts(m);
    })();
    return () => {
      live = false;
    };
  }, [lib, data]);
  if (data.cap === 0) return <p className="muted study-closed">{t('study.closed')}</p>;
  return (
    <div className="study-entrance">
      <p className="study-lead">{t('study.lead')}</p>
      <ul className="study-cards" aria-label={t('study.pick')}>
        {data.characters.map((c) => (
          <li key={c.key}>
            <button type="button" className="study-card-pick" onClick={() => onPick(c.key)} aria-label={t('study.with', { name: c.name })}>
              <span className="study-card-face">
                <StagePicture who={c.who} club={club} />
              </span>
              <b className="study-card-name">{c.name}</b>
              <span className="study-card-count">{t('study.photos', { n: counts.get(c.key) ?? 0 })}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** No card of today left (docs/02 §10.13): five new cards for today, or a practice with no points. */
export function StudyNoCards({ canAdd, onAdd, onPractice, onClose }: { canAdd: boolean; onAdd: () => void; onPractice: () => void; onClose: () => void }) {
  return (
    <Sheet title={t('study.noCardsTitle')} onClose={onClose} className="study-nocards" footer={<Button onClick={onClose}>{t('study.close')}</Button>}>
      <p>{t('study.noCards')}</p>
      <div className="study-nocards-actions">
        {canAdd && (
          <Button variant="primary" big onClick={onAdd}>
            {t('topics.addNew')}
          </Button>
        )}
        <Button variant="secondary" big onClick={onPractice}>
          {t('study.practice')}
        </Button>
      </div>
    </Sheet>
  );
}

type Phase = 'QUIZ' | 'TOAST' | 'FINAL' | 'CLOSING' | 'FADE';

/** How long the toast stays before the last photo (ms); a tap goes on at once. */
export const TOAST_MS = 1500;
/** The fade to black at the end (ms). */
export const FADE_MS = 1000;

/**
 * The study session (docs/02 §10.13, docs/06 §4.15). `onEnd(answered)` after the fade (or 「やめる」).
 * @see docs/02 §10.13
 */
export function StudySession({
  api,
  voice,
  data,
  club,
  queue: first,
  items,
  capped,
  cap,
  said,
  onEnd,
}: {
  api: LearningApi;
  voice: Voice | null;
  data: StudyData;
  club: Pick<ClubRef, 'colors'>;
  queue: readonly QueueCard[];
  items: ReadonlyMap<string, VocabItem>;
  /** Today's points against the cap. */
  capped: number;
  cap: number;
  said: ReadonlyMap<string, Said>;
  onEnd: (answered: number) => void;
}) {
  const her = data.her!;
  const lib = useArt();
  const portrait = usePortrait();
  const total = first.length;
  const round = useMemo(() => nextRound(data.date), [data.date]);
  const [queue, setQueue] = useState<readonly QueueCard[]>(first);
  const [index, setIndex] = useState(0);
  const [points, setPoints] = useState(capped);
  const [phase, setPhase] = useState<Phase>('QUIZ');
  const [flow, setFlow] = useState<StudyFlow>(FLOW_START);
  const flowRef = useRef(flow);
  flowRef.current = flow;
  const [current, setShown] = useState<Shown | null>(null);
  const [last, setLast] = useState<Shown | null>(null);
  const [flash, setFlash] = useState(0);
  const [endLine, setEndLine] = useState<string | null>(null);
  // Her line near her face (T17-04): the scene's line by the session's own key.
  const [bubble, setBubble] = useState<{ text: string; n: number } | null>(null);
  const say = (scene: StudyScene, n: number, vars: { answer?: string; reviews?: number } = {}): string | undefined => {
    const text = studyLine(her.lines, scene, `${data.seed}|${data.date}|${round}|${n}`, { A: her.name, ...vars });
    if (text) setBubble({ text, n });
    return text;
  };
  const cands = useRef<StudyCandidate[] | null>(null);
  const seenThisTime = useRef(new Set<string>());
  const answered = useRef(0);
  const pool = useMemo(() => [...items.values()], [items]);

  /** Marks a photo seen in its own ledger; a reset unmarks every ledger of the tier first. */
  const markSeen = async (photo: StudyCandidate, reset: boolean) => {
    const list = cands.current ?? [];
    if (reset) {
      const groups = new Set(list.filter((c) => c.tier === photo.tier).map((c) => `${c.source}:${c.group}`));
      for (const g of [...groups].sort()) {
        const [source, group] = g.split(':') as ['study' | 'scene', string];
        if (source === photo.source && group === photo.group) continue;
        await (source === 'study' ? lib.studySeen(her.key, Number(group), NO_PHOTO, true) : lib.sceneSeen(her.key, group, NO_PHOTO, true)).catch(() => undefined);
      }
    }
    await (photo.source === 'study' ? lib.studySeen(her.key, photo.tier, photo.hash, reset) : lib.sceneSeen(her.key, photo.group, photo.hash, reset)).catch(() => undefined);
    cands.current = list.map((c) => (c.hash === photo.hash ? { ...c, seen: true } : reset && c.tier === photo.tier ? { ...c, seen: false } : c));
  };

  /** The photo of a tier for a switch (docs/11 §13), shown and marked seen. */
  const show = async (tier: number, switchNo: number | 'end', avoid?: ReadonlySet<string>): Promise<Shown> => {
    if (!cands.current) cands.current = await candidatesOf(lib, her.key);
    const all = cands.current;
    const opts = { tier, fanService: data.fanService, seed: `${data.seed}|${data.date}|${round}|${switchNo}`, last: current?.hash, hasCostume: Boolean(her.costume) };
    const fresh = avoid ? pickStudyPhoto(all.filter((c) => !avoid.has(c.hash)), opts) : undefined;
    const pick = fresh?.kind === 'PHOTO' ? fresh : pickStudyPhoto(all, opts);
    if (pick.kind !== 'PHOTO') return { kind: pick.kind };
    const p = pick.photo;
    const out: Shown = { kind: 'PHOTO', hash: p.hash, url: p.source === 'study' ? lib.studyUrl(p.hash) : lib.sceneUrl(p.hash), fresh: !p.seen };
    seenThisTime.current.add(p.hash);
    await markSeen(p, pick.reset);
    return out;
  };

  useEffect(() => {
    let live = true;
    say('start', 0);
    void show(1, 0).then((s) => live && setShown(s));
    return () => {
      live = false;
    };
    // The first photo once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The ending (docs/02 §10.13): the toast, then the last photo, her line, the fade. */
  const toEnd = () => {
    setPhase('TOAST');
    void (async () => {
      say('toast', answered.current + 1);
      setLast(await show(4, 'end', seenThisTime.current));
      const stats = await api.stats().catch(() => null);
      const reviews = stats?.dueForecast[1] ?? 0;
      setEndLine(studyLine(her.lines, 'end', `${data.seed}|${data.date}|${round}|end`, { A: her.name, reviews }) ?? t('study.endLine', { name: her.name, reviews }));
    })();
  };
  useEffect(() => {
    if (phase === 'TOAST') {
      const id = setTimeout(() => setPhase((p) => (p === 'TOAST' ? 'FINAL' : p)), TOAST_MS);
      return () => clearTimeout(id);
    }
    if (phase === 'FADE') {
      const id = setTimeout(() => onEnd(answered.current), FADE_MS);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [phase, onEnd]);

  const card = queue[index];
  const item = card ? items.get(card.itemId) : undefined;
  const left = Math.max(0, queue.length - index);
  const fill = Math.min(1, flow.answered / Math.max(1, total));
  // The last photo once the toast has gone; until then the session's.
  const shown = phase === 'QUIZ' || phase === 'TOAST' ? current : (last ?? current);
  const photo =
    shown?.kind === 'PHOTO' && shown.url ? (
      <img key={shown.hash} className="study-photo" src={shown.url} alt={t('study.photoAlt', { name: her.name })} draggable={false} />
    ) : shown ? (
      <div key={shown.kind} className="study-photo study-photo-art">
        <StagePicture who={{ ...her.who, ...(shown.kind === 'COSTUME' && her.costume ? { art: her.costume } : {}) }} club={club} />
      </div>
    ) : null;
  const ending = phase !== 'QUIZ';
  return (
    <div className={`study-session${ending ? ' ending' : ''}`} data-phase={phase} data-tier={flow.act}>
      {portrait && <OneScreen />}
      <div className="study-stage" aria-hidden={phase === 'QUIZ' ? undefined : 'true'}>
        {photo}
        {flash > 0 && <div key={flash} className="study-flash" aria-hidden="true" />}
        {phase === 'QUIZ' || phase === 'TOAST' ? (
          bubble && (
            <p key={bubble.n} className="study-bubble study-says" role="status" aria-live="polite">
              <span className="study-bubble-name">{her.name}</span>
              {bubble.text}
            </p>
          )
        ) : null}
        <div className="study-gauge" role="progressbar" aria-label={t('study.gauge')} aria-valuemin={0} aria-valuemax={total} aria-valuenow={flow.answered}>
          <span style={{ height: `${fill * 100}%` }} />
        </div>
      </div>
      {!ending && (
        <div className="study-side">
          <div className="study-top">
            <Button className="study-quit" onClick={() => onEnd(answered.current)}>
              {t('learn.quitShort')}
            </Button>
            <span className="study-left">{t('study.left', { n: left })}</span>
          </div>
          {card && item && (
            <div className="study-glass">
              <QuestionView
                key={`${card.cardId}:${index}`}
                bare
                card={card}
                item={item}
                pool={pool}
                progress={{ at: index + 1, of: queue.length }}
                dayPoints={points}
                cap={cap}
                voice={voice}
                time={undefined}
                autoNext={false}
                said={said.get(card.itemId)}
                onPaused={() => undefined}
                onAnswer={(verdict, ms, text) => {
                  answered.current++;
                  const step = afterStudyAnswer(flowRef.current, verdict !== 'WRONG', total);
                  setFlow(step.flow);
                  // Her line: the act's, then a run's, else praise; a wrong answer is teased and told.
                  const n = answered.current;
                  if (verdict === 'WRONG') say('wrong', n, { answer: card.mode === 'RECOG' || card.mode === 'LISTEN' ? (item.meanings[0] ?? withArticle(item)) : withArticle(item) });
                  else if (step.actLine) say(step.actLine === 2 ? 'act2' : 'act3', n);
                  else if (step.streak) say(step.streak === 5 ? 'streak5' : 'streak10', n);
                  else say('right', n);
                  if (step.change !== 'NONE') {
                    setFlash((n) => n + 1);
                    void show(step.flow.act, step.flow.switchNo).then(setShown);
                  }
                  return api.answer(card.cardId, verdict, ms, text);
                }}
                onNext={(outcome) => {
                  if (outcome) setPoints((p) => p + outcome.earned);
                  // A card missed comes back once at the end, as in today's study.
                  const again = outcome?.rating === 'AGAIN' && queue.filter((c) => c.cardId === card.cardId).length < 2;
                  const next = again ? [...queue, { ...card, memory: outcome.memory }] : queue;
                  if (index + 1 >= next.length) {
                    setQueue(next);
                    toEnd();
                    return;
                  }
                  setQueue(next);
                  setIndex(index + 1);
                }}
                onQuit={() => onEnd(answered.current)}
              />
            </div>
          )}
        </div>
      )}
      {phase === 'TOAST' && (
        <button type="button" className="study-toast" onClick={() => setPhase('FINAL')}>
          <span className="study-toast-word">{t('study.toast')}</span>
        </button>
      )}
      {(phase === 'FINAL' || phase === 'CLOSING') && (
        <button type="button" className="study-final" onClick={() => setPhase(phase === 'FINAL' ? 'CLOSING' : 'FADE')} aria-label={t(phase === 'FINAL' ? 'study.next' : 'study.finish')}>
          {shown?.kind === 'PHOTO' && shown.fresh && <b className="scene-new study-new">NEW</b>}
          {phase === 'CLOSING' && endLine && (
            <span className="study-bubble study-end-line" role="status">
              {endLine}
            </span>
          )}
        </button>
      )}
      {phase === 'FADE' && <div className="study-fade" aria-hidden="true" />}
    </div>
  );
}

/**
 * The study's whole flow from the start screen: the entrance, no cards left, the session.
 * @see docs/02 §10.13
 */
export function StudyTogether({
  api,
  voice,
  study,
  audio,
  onRunning,
  onDone,
}: {
  api: LearningApi;
  voice: Voice;
  study: StudyApi;
  audio: boolean;
  /** The session takes the screen (the heading and the tabs step aside). */
  onRunning: (on: boolean) => void;
  /** A session over: today's study read again. */
  onDone: () => void;
}) {
  const [data, setData] = useState<StudyData | null>(null);
  const [run, setRun] = useState<{ data: StudyData; queue: QueueCard[]; items: Map<string, VocabItem>; capped: number; cap: number; said: ReadonlyMap<string, Said> } | null>(null);
  const [empty, setEmpty] = useState<{ key: string; canAdd: boolean } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void study.load().then(setData).catch(() => undefined);
  }, [study]);
  useEffect(() => {
    onRunning(run !== null);
    return () => onRunning(false);
  }, [run, onRunning]);
  if (!data) return <Loading text={t('learn.loading')} />;
  const begin = async (key: string, practice?: QueueCard[]) => {
    const [her, today, items, said] = await Promise.all([study.load(key), api.today(audio), api.items(), api.pairLines().catch(() => new Map<string, Said>())]);
    const queue = practice ?? [...today.due, ...today.fresh];
    if (queue.length === 0) return setEmpty({ key, canAdd: true });
    setEmpty(null);
    setRun({ data: her, queue, items: new Map(items.map((x) => [x.id, x])), capped: today.capped, cap: today.cap, said });
  };
  if (run)
    return (
      <StudySession
        api={api}
        voice={audio ? voice : null}
        data={run.data}
        club={study.club}
        queue={run.queue}
        items={run.items}
        capped={run.capped}
        cap={run.cap}
        said={run.said}
        onEnd={() => {
          setRun(null);
          onDone();
        }}
      />
    );
  return (
    <>
      <StudyEntrance data={data} club={study.club} onPick={(k) => void begin(k)} />
      {note && (
        <p className="note" role="status">
          {note}
        </p>
      )}
      {empty && (
        <StudyNoCards
          canAdd={empty.canAdd}
          onAdd={() =>
            void api.addNewToday(5).then((ok) => {
              if (ok) return begin(empty.key);
              setEmpty({ ...empty, canAdd: false });
              setNote(t('study.noMoreNew'));
              return undefined;
            })
          }
          onPractice={() =>
            void api.practice(10).then((q) => {
              if (q.length === 0) {
                setEmpty(null);
                setNote(t('study.noPractice'));
                return undefined;
              }
              return begin(empty.key, q);
            })
          }
          onClose={() => setEmpty(null)}
        />
      )}
    </>
  );
}
