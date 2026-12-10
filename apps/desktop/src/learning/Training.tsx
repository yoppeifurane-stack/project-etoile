/**
 * The training (ADR-027, docs/02 §10.15, docs/06 §4.15, T24-03): the learning's own mode, calmer than
 * studying together, on the same stage (`studyStage.tsx`). Her training photos (one tier, the ones not
 * seen first), the next one every 5 right answers in a slow crossfade (no flash, no shake); a thin
 * bar of the cards done under 「やめる」 and 「残り n」; the small feel of a right and a wrong answer;
 * her study voices (fan service 1 and up, never at the 「最小」 display). At the end her clear image in
 * the same frame, 「クリア」 and one line of the round, and 「今日はここまで」 (the study day, T23-03)
 * or 「もう少し続ける」. The cards, the spacing, the scoring and the points are today's study's own.
 * @see docs/02_gdd.md §10.15, docs/06_ui_ux.md §4.15, docs/11_art_pipeline.md §14
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CLEAR_TIER, TRAINING_TIER, pickTrainingPhoto, type StudyCandidate } from '@etoile/core';
import type { QueueCard, VocabItem } from '@etoile/learning';
import type { StudyVoiceScene } from '@etoile/assets';
import type { ClubRef, PartnerData, StudyData } from '../ipc/protocol.ts';
import { useArt } from '../art/library.ts';
import { t } from '../i18n/index.ts';
import { Button } from '../ui/controls.tsx';
import { usePortrait } from '../ui/media.ts';
import { feel, trainingFeel } from '../ui/feel.ts';
import { shake } from '../ui/motion/index.tsx';
import { audio } from '../audio/index.ts';
import { StagePicture } from '../stage/Stage.tsx';
import { useSceneSnapshot } from '../scene/useScene.ts';
import { sceneBackground } from '../stage/background.ts';
import type { LearningApi } from './api.ts';
import { fmt, type Said } from './Card.tsx';
import type { StudyTime, Voice } from './Vocabulary.tsx';
import { TRAINING_START, afterTrainingAnswer, type TrainingFlow } from './studyFlow.ts';
import {
  PhotoBackdrop,
  StudyShade,
  StudyCard,
  StudyOneScreen,
  StudyPhoto,
  StudyTop,
  photoCandidates,
  playStudyVoice,
  useCardSpace,
  type Shown,
  type StudyHer,
} from './studyStage.tsx';

/** The partner in the training: a main's content id (her photos and voices), else none (a player of the club, T24-02). */
export interface TrainingHer extends StudyHer {
  readonly key?: string | undefined;
}

/** What the open save says of the training (the study's data, T24-03). */
export interface TrainingSettings {
  readonly fanService: number;
  /** The character layer's 「最小」 display: the place, not her; no voice. */
  readonly minimal: boolean;
  /** The save's seed and today's date: the photos' display stream. */
  readonly seed: string;
  readonly date: string;
}

/** The study day's end (T23-03): `can` in an action slot. */
export interface TrainingDay {
  readonly can: boolean;
  readonly onEnd: () => void;
}

/** How many trainings began today (the photos' display stream). */
function nextRound(date: string): number {
  const key = 'etoile.training.round';
  try {
    const was = JSON.parse(localStorage.getItem(key) ?? 'null') as {
      date?: string;
      n?: number;
    } | null;
    const n = was?.date === date ? (was.n ?? 0) + 1 : 1;
    localStorage.setItem(key, JSON.stringify({ date, n }));
    return n;
  } catch {
    return 1;
  }
}

/**
 * The place of the study behind her (T10-06; the training at the 「最小」 display, T24-03): the library
 * by day, the cafe after, the scene director's background picture (`docs/12`) when it has one.
 * @see docs/06_ui_ux.md §4.15, docs/12_assets.md
 */
export function useStudyPlace(time: StudyTime | undefined, picture?: string): string {
  const snap = useSceneSnapshot();
  const at = time ?? 'night';
  return sceneBackground(
    { location: at === 'day' ? 'locker' : 'cafe', time: at, weather: 'clear' },
    picture ?? (snap.scene === 'learning' ? snap.background?.url : undefined),
  );
}

/**
 * The training's partner (T24-03): a main with the study's data of her (her content id, her casual
 * picture); one of the club's French speakers (T24-02) with her picture alone. Null: no partner.
 * @see docs/02_gdd.md §10.8, §10.15
 */
export function trainingHer(partner: PartnerData, study?: StudyData['her']): TrainingHer | null {
  const p = partner.partner;
  if (!p) return null;
  if (partner.key && study?.key === partner.key)
    return {
      key: study.key,
      name: study.name,
      who: study.who,
      ...(study.costume ? { costume: study.costume } : {}),
    };
  return { name: p.name, who: p };
}

/** A layer of the photo's crossfade. */
interface Layer {
  readonly shown: Shown;
  readonly n: number;
}

/**
 * The training session (docs/02 §10.15). `onClear(answered)` when the clear shows (the session's
 * after: today's affinity, the topics); `onMore` for 「もう少し続ける」, `onBack` to the entrance.
 * @see docs/02_gdd.md §10.15, docs/06_ui_ux.md §4.15
 */
export function TrainingSession({
  api,
  voice,
  her,
  settings,
  club,
  time,
  queue: first,
  items,
  capped,
  said,
  day,
  onClear,
  onMore,
  onBack,
}: {
  api: LearningApi;
  voice: Voice | null;
  /** Null: no partner. */
  her: TrainingHer | null;
  settings: TrainingSettings;
  club: Pick<ClubRef, 'colors'>;
  time: StudyTime | undefined;
  queue: readonly QueueCard[];
  items: ReadonlyMap<string, VocabItem>;
  /** Today's points. */
  capped: number;
  said: ReadonlyMap<string, Said>;
  /** Present once a card of today was graded (T23-03). */
  day: TrainingDay | undefined;
  onClear?: (answered: number) => void;
  onMore: () => void;
  onBack: () => void;
}) {
  const lib = useArt();
  const portrait = usePortrait();
  const fx = trainingFeel();
  const round = useMemo(() => nextRound(settings.date), [settings.date]);
  // Her photo, her voices: never at the 「最小」 display; the voices from fan service 1 (her study's).
  const shows = her !== null && !settings.minimal;
  const voiced = shows && Boolean(her.key) && settings.fanService >= 1;
  const say = (scene: StudyVoiceScene) => void (voiced && playStudyVoice(lib, her!.key!, scene));
  const place = useStudyPlace(time);
  const [queue, setQueue] = useState<readonly QueueCard[]>(first);
  const [index, setIndex] = useState(0);
  const [points, setPoints] = useState(capped);
  const [phase, setPhase] = useState<'QUIZ' | 'CLEAR'>('QUIZ');
  const flowRef = useRef<TrainingFlow>(TRAINING_START);
  const [layers, setLayers] = useState<readonly Layer[]>([]);
  const [result, setResult] = useState({ right: 0, answered: 0, earned: 0 });
  const tally = useRef({ right: 0, answered: 0, earned: 0 });
  const shot = useRef<HTMLDivElement>(null);
  const [sessionEl, setSessionEl] = useState<HTMLDivElement | null>(null);
  const [glassEl, setGlassEl] = useState<HTMLDivElement | null>(null);
  useCardSpace(sessionEl, glassEl, portrait);
  const cands = useRef<StudyCandidate[] | null>(null);
  const shownThisTime = useRef(new Set<string>());
  const lastHash = useRef<string | undefined>(undefined);
  const pool = useMemo(() => [...items.values()], [items]);

  /** The photo of a tier (training or clear), shown and marked seen in its ledger. */
  const pick = async (
    tier: typeof TRAINING_TIER | typeof CLEAR_TIER,
    switchNo: number | 'clear',
  ): Promise<Shown> => {
    const h = her!;
    if (!h.key) return { kind: tier === TRAINING_TIER && h.costume ? 'COSTUME' : 'BASE' };
    if (!cands.current) cands.current = await photoCandidates(lib, h.key);
    const got = pickTrainingPhoto(cands.current, {
      tier,
      seed: `${settings.seed}|${settings.date}|${round}|training|${switchNo}`,
      last: lastHash.current,
      hasCostume: Boolean(h.costume),
      shown: shownThisTime.current,
    });
    if (got.kind !== 'PHOTO') return { kind: got.kind };
    const p = got.photo;
    shownThisTime.current.add(p.hash);
    lastHash.current = p.hash;
    await lib.studySeen(h.key, got.tier, p.hash, got.reset).catch(() => undefined);
    cands.current = cands.current.map((c) =>
      c.hash === p.hash
        ? { ...c, seen: true }
        : got.reset && c.tier === got.tier
          ? { ...c, seen: false }
          : c,
    );
    return { kind: 'PHOTO', hash: p.hash, url: lib.studyUrl(p.hash), fresh: !p.seen };
  };
  /** The next layer: it fades in over the one before (the same picture again changes nothing). */
  const put = (s: Shown) =>
    setLayers((ls) => {
      const top = ls[ls.length - 1];
      if (top && top.shown.kind === s.kind && top.shown.hash === s.hash) return ls;
      return [...ls.slice(-1), { shown: s, n: (top?.n ?? 0) + 1 }];
    });
  // The layer below goes once the new one has faded in.
  useEffect(() => {
    if (layers.length < 2) return undefined;
    const id = setTimeout(() => setLayers((ls) => ls.slice(-1)), fx.crossfadeMs);
    return () => clearTimeout(id);
  }, [layers, fx.crossfadeMs]);

  useEffect(() => {
    let live = true;
    say('start');
    if (shows) void pick(TRAINING_TIER, 0).then((s) => live && put(s));
    return () => {
      live = false;
      audio.stopVoice();
    };
    // The first photo once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The end (docs/02 §10.15): her clear image in the same frame, 「クリア」, the round's line, her closing voice. */
  const toClear = () => {
    if (phase === 'CLEAR') return;
    setResult({ ...tally.current });
    setPhase('CLEAR');
    feel('session_complete');
    say('end');
    onClear?.(tally.current.answered);
    if (shows) void pick(CLEAR_TIER, 'clear').then(put);
  };
  // 「やめる」: the answers given count; with none, straight back.
  const quit = () => (tally.current.answered > 0 ? toClear() : onBack());

  const card = queue[index];
  const item = card ? items.get(card.itemId) : undefined;
  const left = Math.max(0, queue.length - index);
  const done = Math.min(1, index / Math.max(1, queue.length));
  const top = layers[layers.length - 1]?.shown;
  const fade = { animationDuration: `${fx.crossfadeMs}ms` };
  return (
    <div ref={setSessionEl} className="study-session training" data-phase={phase}>
      {shows &&
        layers.map((l) =>
          l.shown.kind === 'PHOTO' && l.shown.url ? (
            <div key={l.n} className="training-layer" style={fade}>
              <PhotoBackdrop url={l.shown.url} />
            </div>
          ) : null,
        )}
      {portrait && <StudyOneScreen />}
      <div className="study-stage" aria-hidden={phase === 'QUIZ' ? undefined : 'true'}>
        <div ref={shot} className="study-shot">
          {shows ? (
            layers.map((l) => (
              <div
                key={l.n}
                className="training-layer"
                style={fade}
                data-photo={l.shown.kind === 'PHOTO' ? l.shown.hash : l.shown.kind}
              >
                <StudyPhoto shown={l.shown} her={her!} club={club} />
              </div>
            ))
          ) : (
            <div className="study-photo training-place" style={{ background: place }} />
          )}
        </div>
      </div>
      {/* T24-05: the word (and the clear's panel) lies on her photo's foot, the shade under it. */}
      {portrait && <StudyShade />}
      {phase === 'QUIZ' ? (
        <div className="study-side">
          <div className="training-head">
            <StudyTop left={left} onQuit={quit} />
            <div
              className="training-bar"
              role="progressbar"
              aria-label={t('training.progress')}
              aria-valuemin={0}
              aria-valuemax={queue.length}
              aria-valuenow={index}
            >
              <i style={{ width: `${Math.round(done * 1000) / 10}%` }} />
            </div>
          </div>
          {card && item && (
            <StudyCard
              glassRef={setGlassEl}
              key={`${card.cardId}:${index}`}
              card={card}
              item={item}
              pool={pool}
              progress={{ at: index + 1, of: queue.length }}
              dayPoints={points}
              voice={voice}
              said={said.get(card.itemId)}
              onAnswer={(verdict, ms, text) => {
                const right = verdict !== 'WRONG';
                const step = afterTrainingAnswer(flowRef.current, right, fx.photoEvery);
                flowRef.current = step.flow;
                tally.current = {
                  ...tally.current,
                  answered: tally.current.answered + 1,
                  right: tally.current.right + (right ? 1 : 0),
                };
                // Her voice: a run's, else praise; a miss its own.
                if (!right) say('wrong');
                else say(step.streak === 5 ? 'streak5' : step.streak === 10 ? 'streak10' : 'right');
                // The small feel (feel.json training_*): its sound and buzz, a small shake (none under 「動きを減らす」).
                feel(right ? 'training_right' : 'training_wrong');
                shake(shot.current, right ? 'RIGHT' : 'SOFT');
                if (step.change && shows) void pick(TRAINING_TIER, step.flow.switchNo).then(put);
                return api.answer(card.cardId, verdict, ms, text).then((o) => {
                  tally.current = { ...tally.current, earned: tally.current.earned + o.earned };
                  return o;
                });
              }}
              onNext={(outcome) => {
                if (outcome) setPoints((p) => p + outcome.earned);
                // A card missed comes back once at the end, as in today's study.
                const again =
                  outcome?.rating === 'AGAIN' &&
                  queue.filter((c) => c.cardId === card.cardId).length < 2;
                const next = again ? [...queue, { ...card, memory: outcome.memory }] : queue;
                setQueue(next);
                if (index + 1 >= next.length) {
                  setIndex(next.length);
                  toClear();
                  return;
                }
                setIndex(index + 1);
              }}
              onQuit={quit}
            />
          )}
        </div>
      ) : (
        <div className="study-side training-end">
          <span aria-hidden="true" />
          <section className="training-clear" aria-label={t('training.clearLabel')}>
            {top?.kind === 'PHOTO' && top.fresh && <b className="scene-new study-new">NEW</b>}
            <p className="training-clear-head">
              <b className="training-clear-word">{t('training.clear')}</b>
              <span className="training-clear-result">
                {t('training.result', { n: result.right, m: result.answered, p: fmt(result.earned) })}
              </span>
            </p>
            {day && !day.can && <p className="learn-end-noday">{t('learn.end.noDay')}</p>}
            <div className="training-clear-actions">
              {day?.can ? (
                <>
                  <Button
                    variant="primary"
                    big
                    className="main-action learn-day-end"
                    onClick={day.onEnd}
                  >
                    {t('learn.end.dayEnd')}
                  </Button>
                  <Button variant="secondary" className="learn-more" onClick={onMore}>
                    {t('learn.end.goOn')}
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="primary"
                    big
                    className="main-action learn-more"
                    onClick={onMore}
                  >
                    {t('learn.end.goOn')}
                  </Button>
                  <Button variant="secondary" onClick={onBack}>
                    {t('learn.end.back')}
                  </Button>
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

/**
 * The training's entrance (docs/06 §4.15, T24-03; its place on the screen is T24-04's): her face and
 * name, 「相手を変える」, the courses. No partner: one line and 「学習パートナーを選ぶ」 first.
 * @see docs/02_gdd.md §10.15
 */
export function TrainingPartner({
  partner,
  club,
  onPick,
}: {
  partner: PartnerData;
  club: Pick<ClubRef, 'colors'>;
  onPick: () => void;
}) {
  const p = partner.partner;
  if (!p)
    return (
      <div className="training-who none">
        <p>{t('training.noPartner')}</p>
        <Button variant="primary" big onClick={onPick}>
          {t('partner.pick')}
        </Button>
      </div>
    );
  return (
    <div className="training-who">
      <span className="training-face">
        <StagePicture who={p} club={club} />
      </span>
      <span className="training-name">
        <span className="training-label">{t('training.partnerLabel')}</span>
        <b>{p.name}</b>
      </span>
      <Button variant="secondary" className="training-change" onClick={onPick}>
        {t('partner.change')}
      </Button>
    </div>
  );
}
