/**
 * The stage (docs/06 §4.0, ADR-008, T6-05): the home screen. The day's header, the notices, one
 * picture of a character the height of the screen, the dialogue box and the commands. 「絵だけ見る」
 * hides the rest; the old dashboard and the other screens are reached from the commands.
 * T25-01: one header (the date and the phase, the next game and the record, the goal's, the
 * stamina's and the topics' chips, the week's plan only when it has practice or a game), the picture
 * bigger, four tiles in one row (talk, coaching, going out, French) with their preview in words,
 * 「休む」 a small button beside the main one, the team's dark ground behind it all.
 * @see docs/06_ui_ux.md §4.0
 */
import { studyDayTileWords, studyDayWords } from '../learning/studyDay.ts';
import { RivalAce } from '../match/RivalAce.tsx';
import { homeBackground, useHomeCollab } from '../home/background.ts';
import { useRecentPicture } from '../home/recent.ts';
import { playVoice } from '../audio/voice.ts';
import { AssistantGuide, AssistantStagePicture } from '../help/AssistantGuide.tsx';
import { useEffect, useRef, useState } from 'react';
import { KEY_LAYER, choiceButtons, stepKeys, useKeyLayer } from '../a11y/keys.ts';
import { loadPrefs } from '../a11y/prefs.ts';
import { addDays, artFor, dayKind, dayNumber, type DayAction, type Recommendation, type SceneLocation } from '@etoile/core';
import type { ClubRef, DashboardData, DecisionChoiceId, DecisionResult, EventOutcome, EventView, StageData, StageNotice, VenueView, PromiseView } from '../ipc/protocol.ts';
import { PromiseCards } from '../learning/Messages.tsx';
import { Button, CommandTile } from '../ui/controls.tsx';
import { NameTag, SpeechBubble, StaminaWords, WeekStrip, type PlanDay } from '../ui/game.tsx';
import { t, type MessageKey } from '../i18n/index.ts';
import { useArt, wholeUrl } from '../art/library.ts';
import { ScenePhotoSheet, useVenuePhoto } from '../album/ScenePhotos.tsx';
import { useOneScreen } from '../ui/PagedFlow.tsx';
import { Icon, type IconName } from '../ui/icons/index.ts';
import { Portrait } from '../players/Portrait.tsx';
import { Showcase } from './Showcase.tsx';
import { OutingScreen } from './OutingScreen.tsx';
import { ParisMap } from '../learning/ParisMap.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import type { DistrictView } from '../learning/paris.ts';
import { formatTurn } from '../i18n/format.ts';
import { LETTER_ANSWERS, TopicCount, type TopicGate } from '../learning/Topics.tsx';
import { Resources } from '../learning/Resources.tsx';
import { playSe } from './audio.ts';
import { useScene, useSceneSnapshot } from '../scene/useScene.ts';
import { LAYER, director } from '../scene/director.ts';
import { SceneBackdrop } from '../scene/SceneBackdrop.tsx';
import { sceneBackground } from './background.ts';
import { EventPlayer, eventFigure, eventSideCast, outcomeLines } from './EventPlayer.tsx';
import { PressCard } from './Press.tsx';
import { goOutWords, homeRecommendation, previewWords, tilePreview } from './recommend.ts';
import { GoalBand, GoalsSheet } from './Goals.tsx';
import { DecisionSheet, DecisionTag } from './Decision.tsx';
import { Ceremony } from '../ui/Ceremony.tsx';

/** The game day the home's voice last played (once a day, this run of the app). */
let homeVoiceDay = '';

/** 'YYYY-MM-DD' → 「M月D日（曜）」. */
export function dayLabel(date: string, weekday: number): string {
  const [, m, d] = date.split('-');
  return t('day.date', { m: Number(m), d: Number(d), w: t(`day.weekday.${weekday}` as MessageKey) });
}

export type StageTarget = 'VOCABULARY' | 'ROSTER' | 'CONTRACTS' | 'DASHBOARD_DETAIL' | 'TACTICS';

const NOTICE_MARK: Record<StageNotice['kind'], string> = { INJURY: '▲', CONTRACT: '◆', TRADE: '◆' };

function noticeText(n: StageNotice): string {
  switch (n.kind) {
    case 'INJURY':
      return t('stage.notice.INJURY', { name: n.name, weeks: n.weeks });
    case 'TRADE':
      return t('stage.notice.TRADE', { n: n.count });
    case 'CONTRACT':
      return t('stage.notice.CONTRACT', { n: n.count });
  }
}


/** The character's picture: the imported MAIN (the base picture), else the generated portrait. */
/** A's line with a learned word, last before the choice (T6-14; every event since T15-07). */
function withPartner(event: EventView, line: string | undefined): EventView['scenes'] {
  const a = event.cast['A'];
  if (!event.wordLine || !line || !a) return event.scenes;
  return [...event.scenes, { speaker: 'A', name: a.name, text: line, expression: 'SMILE' }];
}

/** The week's badge (T12-13): the week's number in the season, a short word off it. */
export function weekBadgeOf(code: string): { week?: number; word?: string } {
  const m = /^(O|P|W|PO)(\d+)$/.exec(code);
  if (!m) return { word: code };
  const n = Number(m[2]);
  if (m[1] === 'W') return { week: n };
  return { word: t(`home.badge.${m[1]}` as MessageKey, { n }) };
}

/** The week's plan (T12-13): Monday to Sunday, each day's kind from the calendar (practice, the game, off). */
export function weekPlan(c: StageData['calendar']): PlanDay[] {
  const monday = addDays(c.date, -c.weekday);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    const k = dayKind(date, c.year, c.turnCode, c.game?.date);
    const kind: PlanDay['kind'] = k === 'PRACTICE' ? 'practice' : k === 'GAME' || k === 'PRESEASON_GAME' ? 'game' : 'off';
    return { label: t(`day.weekday.${i}` as MessageKey), kind, ...(i === c.weekday ? { today: true } : {}) };
  });
}

/** Where the picture is anchored when it is cut to the room (T12-17): the face centre, else the upper middle. */
export function focalPosition(focal: readonly [number, number] | undefined): { objectPosition: string } {
  const [x, y] = focal ?? [0.5, 0.22];
  const pct = (v: number) => `${Math.round(Math.min(1, Math.max(0, v)) * 1000) / 10}%`;
  return { objectPosition: `${pct(x)} ${pct(y)}` };
}

export function StagePicture({ who, club }: { who: Pick<NonNullable<StageData['character']>, 'name' | 'portrait' | 'art' | 'jersey'>; club: Pick<ClubRef, 'colors'> }) {
  const lib = useArt();
  const art = artFor(who.art, 'MAIN');
  const [failed, setFailed] = useState<string | null>(null);
  if (art && failed !== art.hash)
    return (
      <img
        className="stage-art stage-art-main"
        src={wholeUrl(lib, art.hash)}
        alt={who.name}
        draggable={false}
        // The face kept in sight however small the room (T12-17): the face centre set with the base picture.
        style={focalPosition(art.focal)}
        onError={() => setFailed(art.hash)}
      />
    );
  // Without her picture, the generated one in her own light (T11-03).
  return (
    <Showcase seed={who.portrait.seed} name={who.name}>
      <Portrait seed={who.portrait.seed} appearance={who.portrait.appearance} club={club} {...(who.jersey !== undefined ? { jersey: who.jersey } : {})} size={360} label={who.name} backdrop={false} />
    </Showcase>
  );
}

/**
 * The intimate spots' invitations (ADR-018, docs/02 §11.13): each spot, who is there and who asks
 * the GM to come; he goes (`onGo`) or says no (no penalty: the invitation just goes away).
 */
export function VenuePicker({ venues, busy, onGo, onBack }: { venues: readonly VenueView[]; busy: boolean; onGo: (venue: string, partner: string) => void; onBack: () => void }) {
  const [declined, setDeclined] = useState<readonly string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  useKeyLayer(KEY_LAYER.dialogue, (e) => {
    if (e.key === 'Escape') {
      onBack();
      return 'taken';
    }
    return stepKeys(e, box.current, { choices: choiceButtons(box.current?.querySelector('.outing-list') as HTMLElement | null) });
  });
  const allLocked = venues.length > 0 && venues.every((v) => v.locked === 'FAN_SERVICE');
  const invites = venues.flatMap((v) => (v.locked ? [] : v.present.filter((p) => p.invites && !declined.includes(`${v.id}:${p.playerId}`)).map((p) => ({ v, p }))));
  return (
    <div ref={box} className="stage-dialogue outing-picker venue-picker" role="dialog" aria-label={t('venue.heading')}>
      <p>{allLocked ? t('venue.fanService') : invites.length ? t('venue.heading') : t('venue.nobody')}</p>
      <div className="outing-list">
        {invites.map(({ v, p }) => (
          <span key={`${v.id}:${p.playerId}`} className="venue-invite unique">
            <span>{t('venue.invites', { name: p.name, spot: v.name })}</span>
            <span className="venue-answer">
              <button type="button" className="primary" disabled={busy} onClick={() => onGo(v.id, p.playerId)} aria-label={t('venue.goWith', { name: p.name, spot: v.name })}>
                {t('venue.go')}
              </button>
              <button type="button" disabled={busy} onClick={() => setDeclined([...declined, `${v.id}:${p.playerId}`])} aria-label={t('venue.declineWith', { name: p.name })}>
                {t('venue.decline')}
              </button>
            </span>
          </span>
        ))}
        {!allLocked &&
          venues
            .filter((v) => v.locked === 'FACILITY')
            .map((v) => (
              <span key={v.id} className="venue-locked muted">
                <Icon name="lock" size={16} /> {t('venue.needLevel', { spot: v.name, level: v.facilityLevel ?? 0 })}
              </span>
            ))}
      </div>
      <div className="choices">
        <button type="button" onClick={onBack}>
          {t('outing.cancel')}
        </button>
      </div>
    </div>
  );
}
/** The recommendation's icon (T18-03). */
const REC_ICON: Readonly<Record<Recommendation['kind'], IconName>> = {
  EVENT: 'bubble',
  PROMISE: 'heart',
  INVITE: 'sparkle',
  PRESS: 'bubble',
  WATCH: 'play',
  GAME_PREP: 'whistle',
  TALK: 'bubble',
  OUTING: 'walk',
  STUDY: 'book',
  REST: 'moon',
  NEXT: 'next',
};

/** The moments of an event's outcome: `level_up` for a bond level, `knack` for a knack. */
export function milestones(o: EventOutcome): string[] {
  const out: string[] = [];
  if (o.lines.some((x) => x.kind === 'AFFINITY' && x.levelUp)) out.push('level_up');
  if (o.lines.some((x) => x.kind === 'KNACK')) out.push('knack');
  return out;
}

export function Stage({
  data,
  dashboard,
  busy,
  onAdvance,
  onNextStop,
  onWatch,
  onOpen,
  outcome,
  onAction,
  onOuting,
  onVenue,
  onVenueChoice,
  onVenuePhoto,
  onChoose,
  onDismiss,
  partnerLine,
  guide,
  topics,
  studied,
  onUnlock,
  onPromise,
  onPress,
  onGoalSeen,
  onChapterSeen,
  onDecide,
  onDecided,
  paris,
  onHelp,
}: {
  data: StageData;
  dashboard: DashboardData;
  busy: boolean;
  onAdvance: (action?: DayAction) => void;
  onNextStop: () => void;
  onWatch: () => void;
  onOpen: (target: StageTarget) => void;
  /** What came of the last choice or talk (with the cast it was played by), until dismissed. */
  outcome?: { readonly outcome: EventOutcome; readonly cast: EventView['cast']; readonly place?: string } | null;
  onAction: (action: 'TALK' | 'COACHING') => void;
  /** An outing (T6-10): whom, and where. */
  onOuting: (partner: string, spot: string) => void;
  /** Going to an intimate spot with the main who invited the GM (ADR-018). */
  onVenue?: (venue: string, partner: string) => void;
  /** The choice of the intimate spot's scene (T13-02). */
  onVenueChoice?: (choice?: string) => void;
  /** Records the photo the intimate spot's scene shows (T13-03). */
  onVenuePhoto?: (hash: string) => void;
  onChoose: (choice?: string) => void;
  onDismiss: () => void;
  /** The learning partner's line with a learned word, added to her own scene (T6-14). */
  partnerLine?: string | undefined;
  /** The assistant GM's guide to the stage on the first visit (T7-04, docs/02 §15): she stands on it. */
  guide?: { readonly lines: readonly string[]; readonly onDone: () => void };
  /** Topics (ADR-021, T15-02): shown on the home, and each action needs its cost. Without them (no learning.db), actions need none. */
  topics?: TopicGate | undefined;
  /** Whether a card was ever answered in learning.db (the first hour's study step, T22-05). */
  studied?: boolean | undefined;
  /** Opens the locked scene (T15-03): the answers first (the App's short study), then it plays. */
  onUnlock?: (id: number) => void;
  /** Keeps a promise (T15-04): the outing or the intimate spot with her, without topics. */
  onPromise?: (promise: PromiseView) => void;
  /** Opens the press conference after the last game (T15-09). */
  onPress?: () => void;
  /** The season goal's ceremony seen (T19-01). */
  onGoalSeen?: (year: number) => void;
  /** A chapter's ceremony seen (T19-02). */
  onChapterSeen?: (chapter: string) => void;
  /** A decision card's choice (T21-06): carried out, what came of it. */
  onDecide?: (playerId: number, choice: DecisionChoiceId) => Promise<DecisionResult>;
  /** The decision card closed after a choice: the home reloads. */
  onDecided?: () => void;
  /** The Paris map (T15-06): which outing spots are open; without it (no learning.db) all are. */
  paris?: { readonly load: () => Promise<DistrictView[]> } | undefined;
  /** The screen's 「？」 (T7-04): on the home's header on a phone, where the app's bar is left out (T25-01). */
  onHelp?: () => void;
}) {
  // The stage is one screen by itself (ADR-015): the section's flow does not page it.
  useOneScreen();
  const [pictureOnly, setPictureOnly] = useState(false);
  // The goals' screen (T19-01) and the season goal's ceremony closed on this visit.
  const [goalsOpen, setGoalsOpen] = useState(false);
  // The resource screen (T22-04), from the topic count.
  const [resOpen, setResOpen] = useState(false);
  const [goalShown, setGoalShown] = useState(false);
  // The decision card's sheet (T21-06), and whether a choice was made on it.
  const [decisionOpen, setDecisionOpen] = useState(false);
  const [decided, setDecided] = useState(false);
  // The chapters whose ceremony closed on this visit (T19-02).
  const [chapterShown, setChapterShown] = useState<string | null>(null);
  const [guideFace, setGuideFace] = useState<string | undefined>(undefined);
  const lib = useArt();
  const [line, setLine] = useState<string | undefined>(undefined);
  /** What is being arranged (T12-17): an outing on its own screen of cards, or the intimate spots' invitations (ADR-018). */
  const [inviting, setInviting] = useState<'outing' | 'venue' | null>(null);
  // The Paris map while arranging an outing (T15-06): the locked spots, and the map's sheet
  // (undefined: closed; null: open on no district).
  const [parisMap, setParisMap] = useState<DistrictView[] | null>(null);
  const [mapAt, setMapAt] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (inviting === 'outing' && paris) void paris.load().then(setParisMap, () => setParisMap(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inviting]);
  /** Runs `go` when the action's topics are held, else 「あと n 問」 first (docs/02 §10.12 の1). */
  const need = (a: 'TALK' | 'COACHING' | 'OUTING' | 'VENUE', go: () => void) => (topics ? topics.need(a, go) : go());
  const c = data.calendar;
  const event = data.event;
  const venueScene = event ? undefined : data.venueScene;
  // The contracts ending are told on the contracts screen, not on the home (T12-17).
  const notices = data.notices.filter((n) => n.kind !== 'CONTRACT');
  const shownOutcome = outcome && outcomeLines(outcome.outcome).length > 0 ? outcome : null;
  const playing = event ?? venueScene ?? (shownOutcome ? { cast: shownOutcome.cast } : undefined);
  const who = playing ? (eventFigure(playing, line) ?? data.character) : data.character;
  // The banter's others stand beside her (T22-01): the cast but the speaker, smaller.
  const side = playing && !venueScene ? eventSideCast(playing, line) : [];
  const guiding = guide && !event && !shownOutcome && !inviting ? guide : undefined;
  const locked = busy || Boolean(event) || Boolean(venueScene) || Boolean(shownOutcome) || Boolean(inviting) || Boolean(guiding);
  // An outing's event or outcome is shown at its spot.
  const place = event?.location ?? venueScene?.location ?? shownOutcome?.place;
  const scene = place ? { ...data.scene, location: place as SceneLocation, key: `${place}.${data.scene.time}.${data.scene.weather}` } : data.scene;
  // The scene (docs/12 §5): the stage, or the event (a date) played on it.
  const sceneKey = event ? (event.kind === 'DATE' ? 'date' : 'event') : 'stage';
  useScene(sceneKey, { location: scene.location, time: scene.time, weather: scene.weather, kind: event?.kind }, event ? LAYER.event : LAYER.stage);
  const shown = useSceneSnapshot();
  // The milestones of what came of an event (docs/12 §5 `milestone`): a deeper bond, a knack.
  useEffect(() => {
    if (!outcome) return;
    for (const event of milestones(outcome.outcome)) director.cue('milestone', { event });
  }, [outcome]);
  const picked = shown.scene === sceneKey ? shown.background : undefined;
  // The day and the night tone of the whole app follow the stage's time (T12-01).
  const tone = data.scene.time === 'night' ? 'night' : 'day';
  useEffect(() => {
    document.documentElement.dataset.tone = tone;
  }, [tone]);
  // T25-01: the home's own place without a picture on the team's dark ground (not the place's pale
  // gradient); an event or an outing at its spot keeps the spot's colours.
  const backdrop = <SceneBackdrop css={sceneBackground(scene, picked?.url, dashboard.user?.colors?.primary, picked?.fit, place ? undefined : 'team')} file={picked?.file} url={picked?.url} fit={picked?.fit} />;
  const user = dashboard.user;
  const nm = dashboard.nextMatch;
  const watchable = Boolean(c.game?.today && !c.game.played && nm?.thisTurn);
  // The keys (T9-07): 1 watches today's game; Enter moves the day on only when the setting says so.
  const [stageEnter] = useState(() => loadPrefs().stageEnter);
  const plain = useRef<HTMLDivElement>(null);
  const commands = useRef<HTMLElement>(null);
  const idle = !inviting && !event && !venueScene && !shownOutcome && !guiding;
  // The scene photo (T13-03, docs/11 §12): one not seen yet; kept on through what came of it.
  const venuePhoto = useVenuePhoto(venueScene, onVenuePhoto);
  const [shownPhoto, setShownPhoto] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  useEffect(() => {
    if (typeof venuePhoto.photo === 'string') setShownPhoto(venuePhoto.photo);
  }, [venuePhoto.photo]);
  useEffect(() => {
    if (idle) setShownPhoto(null);
  }, [idle]);
  const photoName = venueScene?.character?.name ?? '';
  useKeyLayer(KEY_LAYER.screen, (e) => stepKeys(e, plain.current, { choices: watchable ? choiceButtons(plain.current?.querySelector('.choices') as HTMLElement | null) : [] }), idle && watchable);
  useKeyLayer(
    KEY_LAYER.stageCommands,
    (e) => (locked || pictureOnly ? 'pass' : stepKeys(e, commands.current, { next: press(() => (c.actionSlot ? onAdvance('REST') : onAdvance())) })),
    stageEnter,
  );
  // Her line by personality × time × stage (T18-03, home_lines.json); the place's narration without her.
  const greeting = data.character?.line ?? t(`stage.narration.${data.scene.location}` as MessageKey);
  const press = (f: () => void) => () => {
    playSe('click');
    f();
  };
  // Today's recommendation (T18-03, docs/02 §17.1): the home's one primary button.
  const chapterPending = Boolean(data.chapter) && chapterShown !== data.chapter?.id && !locked;
  const rec = homeRecommendation(data, topics ? { held: topics.state.held.length, cardsLeft: topics.cardsLeft ?? 0 } : undefined, watchable, studied);
  const recName = rec.partner?.name ?? '';
  const runRec = () => {
    switch (rec.kind) {
      case 'PROMISE': {
        const p = data.promises?.find((x) => x.id === rec.promise);
        if (p && onPromise) onPromise(p);
        return;
      }
      case 'INVITE':
        return need('VENUE', () => onVenue?.(rec.venue!, rec.partner!.playerId));
      case 'PRESS':
        return onPress?.();
      case 'WATCH':
        return onWatch();
      case 'GAME_PREP':
        return onOpen('TACTICS');
      case 'TALK':
        return need('TALK', () => onAction('TALK'));
      case 'OUTING':
        return need('OUTING', () => setInviting('outing'));
      case 'STUDY':
        return onOpen('VOCABULARY');
      case 'REST':
        return onAdvance('REST');
      case 'EVENT':
        return;
      case 'NEXT':
        return onNextStop();
    }
  };
  // The study day's preview (T23-03): in an action slot, what studying today would bring.
  const studyPv = c.actionSlot && topics?.studyDay && topics.studyDay.cards > 0 ? studyDayWords(topics.studyDay) : undefined;
  // The French tile (T25-01): in an action slot it uses the day (ADR-026) — 「1日使う」 and today's new
  // words and reviews; none left today, 「今日の分は終わり」 (still pressable: the learning screen).
  const sd = topics?.studyDay;
  const frenchNotes = !sd ? [] : sd.cards <= 0 ? [t('home.pv.studyDone')] : c.actionSlot ? [t('home.pv.usesDay'), studyDayTileWords(sd)] : [];
  const recChips = [...previewWords(rec.preview), ...(rec.kind === 'STUDY' && studyPv ? [studyPv] : [])];
  // The header's phase chip (T25-01): the week's badge in words (「第3週」「オフ1」).
  const phase = weekBadgeOf(c.turnCode);
  const plan = weekPlan(c);
  // The tiles (T25-01): talk, coaching, going out, French — 「表示 最小」 coaching and French.
  const held = topics?.state.held.length;
  const minimal = data.settings.display === 'MINIMAL';
  const partners = Boolean(data.outing?.partners.length);
  // 「出かける」 is the outing and the intimate spots in one; their preview is one range while a spot is open.
  const venuesOpen = Boolean(data.venues && [...data.venues.facility, ...data.venues.outside].some((v) => !v.locked));
  const outPv = previewWords(tilePreview('OUTING', held), true);
  const goOut = goOutWords(tilePreview('OUTING', held), venuesOpen ? tilePreview('VENUE', held) : undefined);
  const venuePv = previewWords(tilePreview('VENUE', held), true);
  const talkPv = tilePreview('TALK', held, data.shortTalk);
  const tiles = [
    ...(c.actionSlot && !minimal
      ? [<CommandTile key="TALK" icon="bubble" label={talkPv.short ? t('day.action.TALK_SHORT') : t('day.action.TALK')} disabled={locked} note={previewWords(talkPv, true)} onClick={press(() => need('TALK', () => onAction('TALK')))} />]
      : []),
    ...(c.actionSlot
      ? [<CommandTile key="COACHING" icon="whistle" label={t('day.action.COACHING')} disabled={locked} note={previewWords(tilePreview('COACHING', held), true)} onClick={press(() => need('COACHING', () => onAction('COACHING')))} />]
      : []),
    ...(c.actionSlot && !minimal
      ? [
          <CommandTile
            key="GO_OUT"
            icon={data.settings.romance === 0 ? 'walk' : 'heart'}
            tone={data.settings.romance === 0 ? 'violet' : 'heart'}
            label={t('home.goOut')}
            disabled={locked || !(partners || data.venues)}
            note={goOut}
            onClick={press(() => (partners ? need('OUTING', () => setInviting('outing')) : need('VENUE', () => setInviting('venue'))))}
          />,
        ]
      : []),
    <CommandTile key="FRENCH" icon="book" label={t('stage.french')} rim="gold" note={frenchNotes} onClick={press(() => onOpen('VOCABULARY'))} />,
  ];
  // What the home shows big (T12-00, ADR-016): one place decides, so the home and the collaboration
  // art (T12-10, which adds `collab` here while no event plays) stay out of each other's way.
  const homeCollab = useHomeCollab();
  // T21-03: a picture taken in lately, before the character (only while nothing plays).
  const recent = useRecentPicture(lib, c.date, idle);
  // Her imported home voice (T21-04, docs/12 §10.4): once a game day, when the home is quiet.
  const speaker = data.character?.id;
  useEffect(() => {
    if (!idle || !speaker || homeVoiceDay === c.date) return;
    homeVoiceDay = c.date;
    playVoice(lib, speaker, 'home');
  }, [idle, speaker, c.date, lib]);
  const home = homeBackground({ ...(who ? { character: who } : {}), ...(data.memorial ? { memorial: data.memorial } : {}), ...(idle ? { collab: homeCollab } : {}), ...(idle && recent ? { recent } : {}) });
  const picture = (
    <div className="stage-picture">
      {shownPhoto && (venueScene || shownOutcome) ? (
        <img className="stage-art stage-scene-photo" src={lib.sceneUrl(shownPhoto)} alt={t('scenePhoto.alt', { name: photoName, spot: venueScene?.title ?? '' })} draggable={false} />
      ) : guiding && dashboard.user ? (
        <AssistantStagePicture key="assistant" club={dashboard.user} {...(guideFace ? { expression: guideFace } : {})} />
      ) : home.kind === 'collab' ? (
        <img className="stage-art stage-collab" src={home.art.url} alt={t('home.collabAlt')} draggable={false} />
      ) : home.kind === 'recent' ? (
        <img className="stage-art stage-recent" src={home.art.url} alt={t('home.recentAlt')} draggable={false} />
      ) : home.kind === 'character' ? (
        <>
          <StagePicture key={home.character.name} who={home.character} club={user} />
          {side.length > 0 && (
            <div className="stage-side" aria-hidden="true">
              {side.map((c) => (
                <div key={c.playerId} className="stage-side-figure">
                  <StagePicture who={c} club={user} />
                </div>
              ))}
            </div>
          )}
        </>
      ) : home.kind === 'memorial' ? (
        <img className="stage-art stage-memorial" src={wholeUrl(lib, home.hash)} alt={t('memorial.heading')} draggable={false} />
      ) : null}
    </div>
  );
  if (inviting === 'outing' && data.outing)
    return (
      <section className="stage ds-home outing-stage" data-scene={scene.key} aria-label={t('stage.heading')}>
        {backdrop}
        <OutingScreen
          outing={data.outing}
          club={user}
          time={data.scene.time}
          busy={busy}
          {...(data.venues ? { invites: data.venues.outside, facility: data.venues.facility } : {})}
          preview={{ spot: outPv, venue: venuePv }}
          onGo={(partner, spot) => {
            setInviting(null);
            onOuting(partner, spot);
          }}
          onVenue={(venue, partner) =>
            need('VENUE', () => {
              setInviting(null);
              onVenue?.(venue, partner);
            })
          }
          onClose={() => setInviting(null)}
          {...(paris ? { locked: new Map((parisMap ?? []).filter((d) => !d.open).map((d) => [d.id, d.left])), onMap: (spot?: string) => setMapAt(spot ?? null) } : {})}
        />
        {paris && mapAt !== undefined && (
          <Sheet title={t('paris.heading')} onClose={() => setMapAt(undefined)} className="paris-map-sheet">
            <ParisMap load={paris.load} {...(mapAt ? { focus: mapAt } : {})} />
          </Sheet>
        )}
      </section>
    );
  if (pictureOnly)
    return (
      <section className="stage picture-only" data-scene={scene.key}>
        {backdrop}
        <button type="button" className="stage-back" aria-label={t('stage.showUi')} onClick={() => setPictureOnly(false)}>
          {picture}
        </button>
      </section>
    );
  return (
    // While someone talks (an event, what came of it, the guide, an outing being arranged) the
    // commands step aside (T11-01): nothing looks pressable but greyed, the picture gets the room.
    <section className={`stage ds-home${idle ? '' : ' talking'}${event || venueScene || shownOutcome ? ' in-event' : ''}`} data-scene={scene.key} aria-label={t('stage.heading')}>
      {backdrop}
      {/* The day in one header (T25-01, docs/06 §4.0): the date and the phase; the next game and the
          record; the goal's, the stamina's and the topics' chips; the week's plan when it has practice or
          a game. On a phone the app's bar is left out and its 「？」 is here. */}
      <header className="stage-header home-top home-head">
        <div className="home-head-top">
          <p className="home-day">
            <strong>{dayLabel(c.date, c.weekday)}</strong>
            <span className="home-phase">{phase.week !== undefined ? t('ds.week.aria', { n: phase.week }) : phase.word}</span>
            <span className="home-sky">
              {t(`day.slot.${c.slot}`)}・{t('day.sky', { weather: t(`day.weather.${c.weather}`), temp: c.temperature })}
            </span>
          </p>
          {onHelp && (
            <button type="button" className="home-help" onClick={onHelp} aria-label={t('help.openLabel')} title={t('help.openLabel')}>
              {t('help.open')}
            </button>
          )}
        </div>
        <p className="home-next-line">
          {c.game && !c.game.played ? (
            <span className="home-countdown" aria-label={t('stage.nextGame', { team: c.game.opponent, venue: t(c.game.home ? 'stage.home' : 'stage.away'), days: Math.max(0, dayNumber(c.game.date) - dayNumber(c.date)) })}>
              <span aria-hidden="true">
                {dayNumber(c.game.date) - dayNumber(c.date) <= 0 ? (
                  <b className="big-num">{t('home.gameToday')}</b>
                ) : (
                  <>
                    {t('home.daysToGame')}
                    <b className="big-num">{Math.max(0, dayNumber(c.game.date) - dayNumber(c.date))}</b>
                    {t('home.daysUnit')}
                  </>
                )}
                <small>
                  {' '}vs {c.game.opponent}（{t(c.game.home ? 'stage.home' : 'stage.away')}）
                </small>
              </span>
            </span>
          ) : nm ? (
            <span className="home-countdown">{t('home.head.next', { turn: formatTurn(nm.turnCode), team: nm.opponent.abbr })}</span>
          ) : null}
          {/* The record (T10-09); read out as one line. */}
          <span className="stage-record" aria-label={t('stage.record', { turn: formatTurn(c.turnCode), w: user.wins, l: user.losses, place: user.place })}>
            <span aria-hidden="true">
              <b className="big-num">{user.wins}</b>
              {t('stage.win')}
              <b className="big-num">{user.losses}</b>
              {t('stage.loss')}
            </span>{' '}
            <span aria-hidden="true">{t('stage.standing', { place: user.place })}</span>
          </span>
          <span className="home-cash">{t('stage.cash', { cash: data.cash.toFixed(1) })}</span>
        </p>
        {(data.goals || data.team || topics) && (
          <div className="home-chips">
            {/* The goal (T19-01): pressed, the goals' screen. */}
            {data.goals && <GoalBand goals={data.goals} onOpen={() => setGoalsOpen(true)} />}
            {/* The squad's stamina and morale; pressed, the team's state with its five ranks (T12-17). */}
            {data.team && (
              <button type="button" className="home-status home-chip" aria-label={t('stage.detail')} onClick={press(() => onOpen('DASHBOARD_DETAIL'))}>
                <StaminaWords value={100 - data.team.fatigue} level={data.team.face} />
              </button>
            )}
            {/* The topics (ADR-021, T22-04): pressed, the resources' sheet. */}
            {topics && <TopicCount chip topics={topics.state} {...(topics.resources ? { onOpen: () => setResOpen(true) } : {})} />}
          </div>
        )}
        {/* The week's plan (T12-13): not in a week of rest only. */}
        {plan.some((d) => d.kind !== 'off') && <WeekStrip compact days={plan} />}
      </header>
      {resOpen && topics?.resources && <Resources load={topics.resources} onClose={() => setResOpen(false)} />}
      <div className="stage-middle">
        {picture}
        {/* What comes now and then (T25-01: the record and the topics are in the header, off the picture):
            a decision card, the notices, the preseason game's score. */}
        <div className="home-tags">
          {/* A decision card first (T21-06): above her line's bubble on a phone. */}
          {data.decision && onDecide && <DecisionTag card={data.decision} onOpen={() => setDecisionOpen(true)} />}
          {notices.length === 0 ? (
            <span className="muted home-nonotice">{t('stage.noNotices')}</span>
          ) : (
            <ul className="stage-notices" aria-label={t('stage.notices')}>
              {notices.map((n, i) => (
                <li key={i}>
                  <button type="button" onClick={press(() => onOpen(n.kind === 'INJURY' ? 'ROSTER' : 'CONTRACTS'))}>
                    {NOTICE_MARK[n.kind]} {noticeText(n)}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {c.preseason && <span className="home-tag">{t('day.preseason', { team: c.preseason.opponent, us: c.preseason.userScore, them: c.preseason.opponentScore })}</span>}
        </div>
        <button type="button" className="stage-picture-only" aria-label={t('stage.pictureOnly')} onClick={() => setPictureOnly(true)}>
          <Icon name="image" size={20} />
        </button>
        {/* No photo of her there yet (docs/11 §12): the place's background and her picture, and the way to make one. */}
        {venueScene && venuePhoto.photo === null && venueScene.character && (
          <button type="button" className="scene-photo-make" onClick={press(() => setMaking(true))}>
            <Icon name="image" size={18} /> {t('scenePhoto.make')}
          </button>
        )}
      </div>
      {making && venueScene && (
        <ScenePhotoSheet
          scene={venueScene}
          onClose={() => setMaking(false)}
          onAdded={() => {
            setMaking(false);
            venuePhoto.reload();
          }}
        />
      )}
      {inviting === 'venue' && data.venues ? (
        <VenuePicker
          venues={data.venues.facility}
          busy={busy}
          onGo={(venue, partner) => {
            setInviting(null);
            onVenue?.(venue, partner);
          }}
          onBack={() => setInviting(null)}
        />
      ) : event ? (
        <EventPlayer title={event.title} {...(event.episode !== undefined ? { episode: event.episode } : {})} {...(event.letter ? { letter: true } : {})} lines={withPartner(event, partnerLine)} choices={event.choices} busy={busy} onSpeaker={setLine} onChoose={onChoose} />
      ) : venueScene && !shownOutcome ? (
        <EventPlayer title={venueScene.title} lines={venueScene.lines} choices={venueScene.choices} busy={busy} onSpeaker={setLine} onChoose={(c) => onVenueChoice?.(c)} />
      ) : shownOutcome ? (
        <EventPlayer lines={outcomeLines(shownOutcome.outcome)} busy={busy} onSpeaker={setLine} onClose={onDismiss} />
      ) : guiding && dashboard.user ? (
        <AssistantGuide variant="stage" lines={guiding.lines} club={dashboard.user} onDone={guiding.onDone} onFace={setGuideFace} />
      ) : (
        <div ref={plain} className="stage-dialogue home-talk" role="log">
          {who && <NameTag name={who.name} {...(who.jersey !== undefined ? { jersey: who.jersey } : {})} />}
          <SpeechBubble more={false}>
            <p>{greeting}</p>
            {data.character?.rival && <RivalAce ace={data.character.rival} size={36} />}
          </SpeechBubble>
          {data.lockedScene && (
            <button type="button" className="locked-scene" disabled={busy} onClick={press(() => onUnlock?.(data.lockedScene!.id))}>
              <Icon name="lock" size={20} />
              <span className="locked-scene-title">{data.lockedScene.title}</span>
              <span className="locked-scene-how">{t('letters.unlock', { n: LETTER_ANSWERS })}</span>
            </button>
          )}
          {data.promises && onPromise && <PromiseCards promises={data.promises} canGo={data.calendar.actionSlot && !busy} onGo={(p) => press(() => onPromise(p))()} />}
          {data.press && onPress && <PressCard press={data.press} disabled={busy} onOpen={press(onPress)} />}
          {watchable && rec.kind !== 'WATCH' && (
            <div className="choices">
              <Button variant="secondary" className="stage-watch" disabled={busy} onClick={press(onWatch)}>
                <Icon name="play" size={22} /> {t('stage.watch')}
              </Button>
            </div>
          )}
        </div>
      )}
      {/* The tiles (T25-01): one row of four in an action slot — talk, coaching, going out (the outing and
          the intimate spots in one), French — each with its preview in words under its word; 「表示 最小」
          coaching and French. Out of a slot, French alone. Only a tile that cannot be pressed is grey. */}
      <nav ref={commands} className={`stage-commands ds-tiles home-tiles n${tiles.length}`} aria-label={t('day.actions')}>
        {tiles}
      </nav>
      {/* The one primary button (T18-03, docs/06 §3.3): the assistant GM's recommendation with its
          preview; beside it 「休む」 (「次へ」 out of an action slot, T25-01) and 「次の予定へ」, secondary. */}
      <div className="home-steps">
        <Button variant="primary" big chevron className={`stage-main home-rec rec-${rec.kind.toLowerCase()}`} disabled={locked || rec.kind === 'EVENT'} onClick={press(runRec)} aria-label={t(`home.rec.${rec.kind}` as MessageKey, { name: recName })} title={t('home.rec.label')} data-rec={rec.kind}>
          <span className="home-rec-body">
            <span className="home-rec-main">
              <Icon name={REC_ICON[rec.kind]} size={20} />
              <b>{t(`home.rec.${rec.kind}` as MessageKey, { name: recName })}</b>
              {recChips.map((w) => (
                <span key={w} className="home-rec-chip">
                  {w}
                </span>
              ))}
            </span>
            <span className="home-rec-why">
              {t('home.rec.from')}：{t(`home.rec.why.${rec.reason}` as MessageKey, { name: recName })}
            </span>
          </span>
        </Button>
        <Button variant="secondary" className="home-rest" disabled={locked} onClick={press(() => (c.actionSlot ? onAdvance('REST') : onAdvance()))}>
          <Icon name={c.actionSlot ? 'moon' : 'next'} size={18} />
          <span>{c.actionSlot ? t('day.action.REST') : t('day.next')}</span>
        </Button>
        {rec.kind !== 'NEXT' && (
          <Button variant="secondary" className="home-next" disabled={locked} onClick={press(onNextStop)}>
            {t('day.nextStop')}
          </Button>
        )}
      </div>
      {decisionOpen && data.decision && onDecide && user && (
        <DecisionSheet
          key={data.decision.playerId}
          card={data.decision}
          club={user}
          busy={busy}
          onDecide={(id, choice) => {
            setDecided(true);
            return onDecide(id, choice);
          }}
          onClose={() => {
            setDecisionOpen(false);
            if (decided) onDecided?.();
            setDecided(false);
          }}
        />
      )}
      {goalsOpen && data.goals && (
        <GoalsSheet
          goals={data.goals}
          rec={rec}
          recLabel={t(`home.rec.${rec.kind}` as MessageKey, { name: recName })}
          onRec={locked || rec.kind === 'EVENT' ? undefined : () => { setGoalsOpen(false); press(runRec)(); }}
          onClose={() => setGoalsOpen(false)}
        />
      )}
      {/* A chapter of the club's story reached (T19-02): its BIG ceremony once, before the goal's. */}
      {chapterPending && (
        <Ceremony
          key={data.chapter!.id}
          event="chapter"
          title={t('chapter.ceremony', { n: data.chapter!.n, title: t(`chapter.title.${data.chapter!.id}` as MessageKey) })}
          onClose={() => {
            setChapterShown(data.chapter!.id);
            onChapterSeen?.(data.chapter!.id);
          }}
        />
      )}
      {/* The season's goal met (T19-01): the BIG ceremony once, when nothing else plays. */}
      {data.goals?.season.celebrate && !goalShown && !locked && !chapterPending && (
        <Ceremony
          event="goal_complete"
          title={`${t('goal.ceremony')}「${t(`goal.tier.${data.goals.season.tier}` as MessageKey)}」`}
          onClose={() => {
            setGoalShown(true);
            onGoalSeen?.(data.goals!.season.year);
          }}
        />
      )}
    </section>
  );
}
