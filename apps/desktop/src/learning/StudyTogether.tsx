/**
 * ふたりきりの勉強会 (ADR-023, docs/02 §10.13, docs/06 §4.15, T17-03): the entrance (the 16 mains,
 * with their faces and photo counts; no affinity gate), and the session — the same cards, spacing,
 * scoring and number as today's study, shown over her study photos. Three acts by thirds of the
 * cards (tiers 1, 2, 3, capped by the fan-service setting); a new photo every 3 right answers (a white
 * flash) and a slow zoom between; the toast, the last photo (tier 4) full screen with her closing
 * voice, and a fade to black. 「やめる」 skips the toast and the last photo; the answers given count. No
 * points or affinity of its own (rule 9); the session's messages are not drawn here. T17-09: no lines
 * on screen (her imported voices only), a small card of the word and the choices at the bottom, and
 * nothing over the photo after an answer (a right one goes on by itself; a wrong one is one line).
 * @see docs/02_gdd.md §10.13, docs/06_ui_ux.md §4.15, docs/11_art_pipeline.md §13
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { pickStudyPhoto, studyCandidates, type StudyCandidate } from '@etoile/core';
import type { QueueCard, VocabItem } from '@etoile/learning';
import type { ClubRef, StudyData } from '../ipc/protocol.ts';
import { useArt, type ArtLibrary } from '../art/library.ts';
import { StagePicture } from '../stage/Stage.tsx';
import { t } from '../i18n/index.ts';
import { Button } from '../ui/controls.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { StudyPhotoSheet } from '../album/StudyPhotos.tsx';
import { Loading } from '../ui/Loading.tsx';
import { usePortrait } from '../ui/media.ts';
import { useOneScreen } from '../ui/PagedFlow.tsx';
import { QuestionView, type Voice } from './Vocabulary.tsx';
import type { LearningApi } from './api.ts';
import type { Said } from './Card.tsx';
import { FLOW_START, afterStudyAnswer, type StudyFlow } from './studyFlow.ts';
import { playSe } from '../stage/audio.ts';
import { Confetti, Flash, SHAKES, shake as shakeEl, type ShakeKind } from '../ui/motion/index.tsx';
import { haptic } from '../haptics.ts';
import { isStudyVoiceScene, type StudyVoiceScene } from '@etoile/assets';
import { playVoice } from '../audio/voice.ts';
import { audio } from '../audio/index.ts';

/** What the learning screen asks of the open save for studying together. */
export interface StudyApi {
  /** The settings' cap, the 16 mains, and the one named (`character`). */
  load(character?: string): Promise<StudyData>;
  readonly club: Pick<ClubRef, 'colors'>;
}

/** A hash that names no photo: a ledger's "seen" reset without marking one (docs/11 §13). */
const NO_PHOTO = '0'.repeat(64);
/** The development server's short session (`__etoileDev.studyShort`, T23-08): 0 is the whole queue. */
export const devStudy = { cards: 0 };
/** The gap between her photo's frame and the card under it (T23-07), in px. */
const CARD_GAP = 6;

/**
 * Her photo whole in its frame (T23-08): never cut (contain), at the frame's foot and in the middle
 * across, never zoomed (the slow zoom is the blurred copy's alone).
 * @see docs/06_ui_ux.md §4.15
 */
export const PHOTO_FIT = { objectFit: 'contain', objectPosition: '50% 100%' } as const;

/**
 * The blurred, darkened copy of her photo over the whole screen behind the frame and the card
 * (T23-08): what the photo leaves of its frame, and under the card's word, is her photo, not black.
 * @see docs/06_ui_ux.md §4.15
 */
export function PhotoBackdrop({ url }: { url: string }) {
  return (
    <div className="study-backdrop" aria-hidden="true">
      <img key={url} className="study-photo-blur" src={url} alt="" draggable={false} />
    </div>
  );
}

/**
 * Her photo's frame above the card on a portrait screen (T23-07): the session's `--study-card-space`
 * is the height the card takes at the bottom (and a small gap), so the card and its choices cover
 * nothing of her. It follows the card's own height (a written answer is taller than four choices);
 * a miss folding the card to its one line keeps the frame where it was (the photo does not jump).
 * T23-08: with no card (the toast, the last photo) the last question's frame stays, so her photo
 * does not move at the end.
 * @see docs/06_ui_ux.md §4.15
 */
export function useCardSpace(session: HTMLElement | null, glass: HTMLElement | null, on: boolean): void {
  useLayoutEffect(() => {
    if (!session) return undefined;
    if (!on) {
      session.style.removeProperty('--study-card-space');
      return undefined;
    }
    if (!glass) return undefined;
    const measure = () => {
      // An answered card is not measured (T23-09): a right answer drops the 「わからない」 row and a miss
      // folds to one line, so her photo keeps the question's frame until the next card.
      if (glass.querySelector('.learn-question.answered')) return;
      const space = Math.round(session.getBoundingClientRect().bottom - glass.getBoundingClientRect().top + CARD_GAP);
      if (space > CARD_GAP) session.style.setProperty('--study-card-space', `${space}px`);
    };
    measure();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    ro?.observe(glass);
    ro?.observe(session);
    return () => ro?.disconnect();
  }, [session, glass, on]);
}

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
  /** Her photos' sheet (T17-10), opened by 「写真 n ＋」; its close reads the counts again. */
  const [photosOf, setPhotosOf] = useState<{ key: string; name: string } | null>(null);
  const [reread, setReread] = useState(0);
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
  }, [lib, data, reread]);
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
            </button>
            <button type="button" className="study-card-photos" onClick={() => setPhotosOf({ key: c.key, name: c.name })} aria-label={t('study.photosAddOf', { name: c.name })}>
              {t('study.photosAdd', { n: counts.get(c.key) ?? 0 })}
            </button>
          </li>
        ))}
      </ul>
      {photosOf && (
        <StudyPhotoSheet
          who={photosOf}
          cap={data.cap}
          onClose={() => {
            setPhotosOf(null);
            setReread((n) => n + 1);
          }}
        />
      )}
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

/** T17-09: the closing line's own step (CLOSING) is gone; the last photo carries her closing voice. */
type Phase = 'QUIZ' | 'TOAST' | 'FINAL' | 'FADE';

/**
 * The photo layer's shakes (T17-05, docs/06 §4.15): a right answer small (2px, 0.15s); a run of 5 or
 * 10 and a photo switch big (6px, 0.3s, with the flash); a wrong answer a soft sway sideways (0.4s).
 * Only the photo moves (never the words); 「動きを減らす」 has none. Web Animations: never blocks a tap.
 */
export type StudyShake = ShakeKind;
export const STUDY_SHAKES = SHAKES;

/**
 * Her voice for a scene's line (T17-06, docs/12 §10.4): only the study's slots here.
 * @see docs/12 §10.4
 */
export function playStudyVoice(lib: ArtLibrary, character: string, scene: string): boolean {
  return isStudyVoiceScene(scene) && playVoice(lib, character, scene);
}

/**
 * The thin champagne glass (T17-05): it fills with the right answers (full at the toast), bubbles
 * rising in it. An SVG; the bubbles stop with 「動きを減らす」.
 * @see docs/06 §4.15
 */
function StudyGlass({ fill, label, now, max }: { fill: number; label: string; now: number; max: number }) {
  const clip = `study-glass-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const top = 3;
  const bottom = 60;
  const y = bottom - (bottom - top) * Math.max(0, Math.min(1, fill));
  return (
    <div className="study-gauge" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={now}>
      <svg viewBox="0 0 24 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <defs>
          <clipPath id={clip}>
            <path d="M4.5 3 H19.5 L18 50 Q17 60 12 62 Q7 60 6 50 Z" />
          </clipPath>
        </defs>
        <path className="study-glass-bowl" d="M4.5 3 H19.5 L18 50 Q17 60 12 62 Q7 60 6 50 Z" />
        <g clipPath={`url(#${clip})`}>
          <rect className="study-glass-wine" x="0" y={y} width="24" height={100 - y} />
          {fill > 0 && (
            <g className="study-bubbles">
              {[6, 9, 12, 15, 18].map((x, i) => (
                <circle key={x} cx={x} cy={bottom - 2} r={0.9 + (i % 2) * 0.4} style={{ animationDelay: `${i * 0.35}s` }} />
              ))}
            </g>
          )}
        </g>
        <path className="study-glass-edge" d="M4.5 3 H19.5 L18 50 Q17 60 12 62 Q7 60 6 50 Z" />
        <line className="study-glass-edge" x1="12" y1="62" x2="12" y2="92" />
        <ellipse className="study-glass-edge" cx="12" cy="94" rx="7" ry="2.2" />
      </svg>
    </div>
  );
}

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
  said,
  onEnd,
}: {
  api: LearningApi;
  voice: Voice | null;
  data: StudyData;
  club: Pick<ClubRef, 'colors'>;
  queue: readonly QueueCard[];
  items: ReadonlyMap<string, VocabItem>;
  /** Today's points. */
  capped: number;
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
  const [rights, setRights] = useState(0);
  const shot = useRef<HTMLDivElement>(null);
  // Her photo's frame ends above the card (T23-07, portrait).
  const [sessionEl, setSessionEl] = useState<HTMLDivElement | null>(null);
  const [glassEl, setGlassEl] = useState<HTMLDivElement | null>(null);
  useCardSpace(sessionEl, glassEl, portrait);
  const [shake, setShake] = useState<{ kind: StudyShake; n: number } | null>(null);
  /** Shakes the photo layer (not under 「動きを減らす」). */
  const shakeIt = (kind: StudyShake) => {
    setShake((x) => ({ kind, n: (x?.n ?? 0) + 1 }));
    shakeEl(shot.current, kind);
  };
  // Her voice for the scene (T17-06), with no words on screen since T17-09: an empty slot is silence.
  const say = (scene: StudyVoiceScene) => void playStudyVoice(lib, her.key, scene);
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
    say('start');
    void show(1, 0).then((s) => live && setShown(s));
    return () => {
      live = false;
      audio.stopVoice();
    };
    // The first photo once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The ending (docs/02 §10.13): the toast, then the last photo with her closing voice, the fade. */
  const toEnd = () => {
    setPhase('TOAST');
    // The glass sound, the phone's buzz, the flash; the confetti come with the phase.
    playSe('toast');
    haptic('TOAST');
    setFlash((n) => n + 1);
    say('toast');
    void show(4, 'end', seenThisTime.current).then(setLast);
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
  // Her closing voice with the last photo (T17-06; on the last photo since T17-09).
  useEffect(() => {
    if (phase === 'FINAL') say('end');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const card = queue[index];
  const item = card ? items.get(card.itemId) : undefined;
  const left = Math.max(0, queue.length - index);
  // The glass fills with the right answers; full at the toast (docs/06 §4.15).
  const fill = phase === 'QUIZ' ? Math.min(1, rights / Math.max(1, total)) : 1;
  // The last photo once the toast has gone; until then the session's.
  const shown = phase === 'QUIZ' || phase === 'TOAST' ? current : (last ?? current);
  const photoUrl = shown?.kind === 'PHOTO' && shown.url ? shown.url : null;
  const photo =
    shown?.kind === 'PHOTO' && photoUrl ? (
      <img key={shown.hash} className="study-photo" src={photoUrl} alt={t('study.photoAlt', { name: her.name })} draggable={false} style={PHOTO_FIT} />
    ) : shown ? (
      <div key={shown.kind} className="study-photo study-photo-art">
        <StagePicture who={{ ...her.who, ...(shown.kind === 'COSTUME' && her.costume ? { art: her.costume } : {}) }} club={club} />
      </div>
    ) : null;
  const ending = phase !== 'QUIZ';
  return (
    <div ref={setSessionEl} className={`study-session${ending ? ' ending' : ''}`} data-phase={phase} data-tier={flow.act}>
      {photoUrl && <PhotoBackdrop url={photoUrl} />}
      {portrait && <OneScreen />}
      <div className="study-stage" aria-hidden={phase === 'QUIZ' ? undefined : 'true'}>
        <div ref={shot} className="study-shot" data-shake={shake ? `${shake.kind}:${shake.n}` : undefined}>
          {photo}
        </div>
        {flash > 0 && <Flash key={flash} className="study-flash" />}
        <StudyGlass fill={fill} label={t('study.gauge')} now={phase === 'QUIZ' ? rights : total} max={total} />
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
            <div ref={setGlassEl} className="study-glass">
              <QuestionView
                key={`${card.cardId}:${index}`}
                bare
                compact
                card={card}
                item={item}
                pool={pool}
                progress={{ at: index + 1, of: queue.length }}
                dayPoints={points}
                voice={voice}
                time={undefined}
                autoNext={false}
                said={said.get(card.itemId)}
                onPaused={() => undefined}
                onAnswer={(verdict, ms, text) => {
                  answered.current++;
                  const step = afterStudyAnswer(flowRef.current, verdict !== 'WRONG', total);
                  setFlow(step.flow);
                  // Her voice: a run's, else praise (an act's change is praise: it has no slot); a miss its own.
                  if (verdict === 'WRONG') say('wrong');
                  else if (step.streak) say(step.streak === 5 ? 'streak5' : 'streak10');
                  else say('right');
                  // The effects (T17-05): the photo shakes; a run or a switch shakes big with the flash.
                  if (verdict === 'WRONG') shakeIt('WRONG');
                  else {
                    setRights((r) => r + 1);
                    const big = step.streak > 0 || step.change !== 'NONE';
                    shakeIt(big ? 'BIG' : 'RIGHT');
                    haptic(step.streak > 0 ? 'STRONG' : 'RIGHT');
                    if (big) setFlash((x) => x + 1);
                  }
                  if (step.change !== 'NONE') void show(step.flow.act, step.flow.switchNo).then(setShown);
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
      {phase === 'TOAST' && <Confetti className="study-confetti" />}
      {phase === 'FINAL' && (
        <button type="button" className="study-final" onClick={() => setPhase('FADE')} aria-label={t('study.finish')}>
          {shown?.kind === 'PHOTO' && shown.fresh && <b className="scene-new study-new">NEW</b>}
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
  const [run, setRun] = useState<{ data: StudyData; queue: QueueCard[]; items: Map<string, VocabItem>; capped: number; said: ReadonlyMap<string, Said> } | null>(null);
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
    const all = practice ?? [...today.due, ...today.fresh];
    // The development server can make a session short (the layout check reaches its end, T23-08).
    const queue = import.meta.env.DEV && devStudy.cards > 0 ? all.slice(0, devStudy.cards) : all;
    if (queue.length === 0) return setEmpty({ key, canAdd: true });
    setEmpty(null);
    setRun({ data: her, queue, items: new Map(items.map((x) => [x.id, x])), capped: today.capped, said });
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
