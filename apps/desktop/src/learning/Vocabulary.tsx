/**
 * The French learning screen (docs/06 §4.15, T5-07): sessions of 5/10/20 minutes or reviews
 * only, the question and its feedback, the statistics (no streak), the decks with the CSV import,
 * and the settings (new cards a day, the learning bonus).
 * @see docs/06_ui_ux.md §4.15, docs/02_gdd.md §10
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BONUS_STRENGTHS,
  buildQuestion,
  scoreChoice,
  scoreTyped,
  withArticle,
  type BonusStrength,
  type PointType,
  type Question,
  type QueueCard,
  type Verdict,
  type VocabItem,
} from '@etoile/learning';
import type { DeckRow, LearningSettings, LearningStats, ReviewOutcome } from '@etoile/persistence';
import type { EventOutcome } from '../ipc/protocol.ts';
import { PartnerBox, type PartnerApi } from './Partner.tsx';
import { PartnerStage } from './PartnerStage.tsx';
import { pickBy } from './partnerLines.ts';
import { TALK_START, afterAnswer, lineFor, loadLearnPrefs, saveLearnPrefs, type LearnPrefs, type TalkState } from './partnerTalk.ts';
import type { PartnerLine, PartnerMoment } from '@etoile/content';
import type { PartnerFace } from '../ipc/protocol.ts';
import type { SceneContext } from '@etoile/assets';
import { director } from '../scene/director.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import type { LearningApi, TodayView } from './api.ts';
import { Uses } from './Uses.tsx';
import type { UsesApi } from './uses.ts';

const tk = (k: string) => t(k as MessageKey);

/** Sound for the screen: whether there is any, and saying a text. */
export interface Voice {
  readonly available: () => Promise<boolean>;
  readonly speak: (text: string) => Promise<void>;
}

const TABS = ['STUDY', 'USE', 'STATS', 'DECKS', 'SETTINGS'] as const;
type Tab = (typeof TABS)[number];

/** Plays a moment of the learning scene (a jingle, T9-02); the scene director by default. */
export type Cue = (key: 'learning.answer' | 'learning.end', ctx: SceneContext) => void;
const directorCue: Cue = (key, ctx) => director.cue(key, ctx);

export function Vocabulary({
  api,
  voice,
  uses = null,
  partner = null,
  cue = directorCue,
}: {
  api: LearningApi;
  voice: Voice;
  uses?: UsesApi | null;
  partner?: PartnerApi | null;
  cue?: Cue;
}) {
  const [tab, setTab] = useState<Tab>('STUDY');
  const [prefs, setPrefsState] = useState<LearnPrefs>(() => loadLearnPrefs());
  const setPrefs = (p: LearnPrefs) => {
    setPrefsState(p);
    saveLearnPrefs(p);
  };
  return (
    <section className="vocabulary" aria-label={t('learn.heading')}>
      <h2>{t('learn.heading')}</h2>
      <div role="tablist" className="tabs">
        {TABS.filter((x) => x !== 'USE' || uses).map((x) => (
          <button key={x} type="button" role="tab" aria-selected={x === tab} onClick={() => setTab(x)}>
            {tk(`learn.tab.${x}`)}
          </button>
        ))}
      </div>
      {tab === 'STUDY' && <Study api={api} voice={voice} prefs={prefs} cue={cue} {...(uses ? { onUse: () => setTab('USE') } : {})} {...(partner ? { partner } : {})} />}
      {tab === 'USE' && uses && <Uses api={uses} wallet={async () => (await api.today(false)).wallet} />}
      {tab === 'STATS' && <Stats api={api} />}
      {tab === 'DECKS' && <Decks api={api} />}
      {tab === 'SETTINGS' && <Settings api={api} prefs={prefs} onPrefs={setPrefs} />}
    </section>
  );
}

const ACCENTS = ['é', 'è', 'ê', 'à', 'ç', 'ô', 'û', 'î', 'ï', 'ë', 'ù', 'œ'] as const;
const MINUTES = [5, 10, 20] as const;

type Earned = Readonly<Record<PointType, number>>;
const noPoints: Earned = { IT: 0, TD: 0, MP: 0 };

interface Session {
  readonly queue: readonly QueueCard[];
  readonly index: number;
  /** Ends at this time (ms), or with the queue (reviews only: no time). */
  readonly until: number | null;
  readonly earned: Earned;
  readonly answered: number;
}

function Study({ api, voice, prefs, cue, onUse, partner }: { api: LearningApi; voice: Voice; prefs: LearnPrefs; cue: Cue; onUse?: () => void; partner?: PartnerApi }) {
  // Her face and her last line during a session (T9-01).
  const [talk, setTalk] = useState<TalkState>(TALK_START);
  const [face, setFace] = useState<PartnerFace>('NORMAL');
  const [line, setLine] = useState<PartnerLine | null>(null);
  const sessionKey = useRef('');
  const audioRef = useRef(false);
  const herTalk = partner?.data.partner ? partner.data.talk : undefined;
  /** She speaks at a moment: her line shown (and read aloud) if the settings say so. */
  const say = (moment: PartnerMoment, key: string) => {
    if (!herTalk || !prefs.lines) return;
    const l = lineFor(herTalk, moment, `${sessionKey.current}:${key}`);
    if (!l) return;
    setLine(l);
    if (prefs.speak && audioRef.current) void voice.speak(l.fr).catch(() => undefined);
  };
  const [word, setWord] = useState<VocabItem | undefined>(undefined);
  const [bond, setBond] = useState<EventOutcome | undefined>(undefined);
  /** A session over: the partner reads an example of a word just learned; today's affinity (T6-14). */
  const finish = async (answered: number) => {
    if (answered > 0) cue('learning.end', {});
    if (!partner || answered === 0) return;
    setWord(pickBy(await api.learned(5), new Date().toISOString().slice(0, 13)));
    setBond(await partner.session());
  };
  const [today, setToday] = useState<TodayView | null>(null);
  const [audio, setAudio] = useState(false);
  const [items, setItems] = useState<ReadonlyMap<string, VocabItem>>(new Map());
  const [session, setSession] = useState<Session | null>(null);
  const [done, setDone] = useState<Earned | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = async () => {
    const a = await voice.available();
    setAudio(a);
    audioRef.current = a;
    setToday(await api.today(a));
    setItems(new Map((await api.items()).map((x) => [x.id, x])));
  };
  useEffect(() => {
    refresh().catch((e: unknown) => setError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (error) return <p role="alert">{error}</p>;
  if (!today) return <p>{t('app.loading')}</p>;
  const start = (minutes: number | null) => {
    const queue = minutes === null ? today.due : [...today.due, ...today.fresh];
    if (queue.length === 0) return;
    setDone(null);
    sessionKey.current = new Date().toISOString();
    setTalk(TALK_START);
    setFace('NORMAL');
    setLine(null);
    say('START', 'start');
    setSession({ queue, index: 0, until: minutes === null ? null : Date.now() + minutes * 60_000, earned: noPoints, answered: 0 });
  };
  if (session) {
    const card = session.queue[session.index];
    const item = card ? items.get(card.itemId) : undefined;
    if (!card || !item)
      return null;
    const view = (
      <QuestionView
        key={`${card.cardId}:${session.index}`}
        card={card}
        item={item}
        pool={[...items.values()]}
        progress={{ at: session.index + 1, of: session.queue.length }}
        dayPoints={today.capped}
        cap={today.cap}
        voice={audio ? voice : null}
        onAnswer={(verdict, ms, text) => {
          const next = afterAnswer(talk, verdict);
          setTalk(next.state);
          setFace(next.face);
          if (next.moment) say(next.moment, String(session.index));
          cue('learning.answer', { verdict });
          return api.answer(card.cardId, verdict, ms, text);
        }}
        onNext={(outcome) => {
          const earned = outcome ? { ...session.earned, [outcome.type]: session.earned[outcome.type] + outcome.earned } : session.earned;
          // A card missed comes back once at the end of the session.
          const again = outcome?.rating === 'AGAIN' && session.queue.filter((c) => c.cardId === card.cardId).length < 2;
          const queue = again ? [...session.queue, { ...card, memory: outcome.memory }] : session.queue;
          const index = session.index + 1;
          const over = index >= queue.length || (session.until !== null && Date.now() >= session.until);
          if (over) {
            setSession(null);
            setDone(earned);
            void refresh();
            void finish(session.answered + 1);
          } else {
            setSession({ ...session, queue, index, earned, answered: session.answered + 1 });
            setFace('NORMAL');
          }
          if (outcome) setToday({ ...today, capped: today.capped + outcome.earned });
        }}
        onQuit={() => {
          setSession(null);
          setDone(session.earned);
          void refresh();
          void finish(session.answered);
        }}
      />
    );
    return (
      <div className="learn-session">
        <div className="learn-main">{view}</div>
        {partner?.data.partner && <PartnerStage data={partner.data} club={partner.club} face={face} line={prefs.lines ? line : null} />}
      </div>
    );
  }
  const w = today.wallet;
  return (
    <div className="learn-start">
      {partner && (
        <PartnerBox
          api={partner}
          moment={done ? 'DONE' : 'GREET'}
          word={done ? word : undefined}
          outcome={done ? bond : undefined}
          {...(audio ? { onSpeak: (s: string) => void voice.speak(s) } : {})}
        />
      )}
      {done && (
        <p role="status">
          {t('learn.done', { it: fmt(done.IT), td: fmt(done.TD), mp: fmt(done.MP) })}{' '}
          {onUse && (
            <button type="button" onClick={onUse}>
              {t('learn.tab.USE')}
            </button>
          )}
        </p>
      )}
      <div className="learn-buttons">
        {MINUTES.map((m) => (
          <button key={m} type="button" onClick={() => start(m)} disabled={today.due.length + today.fresh.length === 0}>
            {t('learn.minutes', { n: m })}
          </button>
        ))}
        <button type="button" onClick={() => start(null)} disabled={today.due.length === 0}>
          {t('learn.reviewOnly', { n: today.due.length })}
        </button>
      </div>
      <p>{t('learn.todayCards', { due: today.due.length, fresh: today.fresh.length })}</p>
      <p>{t('learn.dayPoints', { n: fmt(today.capped), cap: today.cap })}</p>
      <p>{t('learn.wallet', { it: fmt(w.IT), td: fmt(w.TD), mp: fmt(w.MP), etoile: fmt(w.ETOILE) })}</p>
      {!audio && <p className="note">{t('learn.noVoice')}</p>}
    </div>
  );
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function QuestionView({
  card,
  item,
  pool,
  progress,
  dayPoints,
  cap,
  voice,
  onAnswer,
  onNext,
  onQuit,
}: {
  card: QueueCard;
  item: VocabItem;
  pool: readonly VocabItem[];
  progress: { at: number; of: number };
  dayPoints: number;
  cap: number;
  voice: Voice | null;
  onAnswer: (verdict: Verdict, ms: number, text?: string) => Promise<ReviewOutcome>;
  onNext: (outcome: ReviewOutcome | null) => void;
  onQuit: () => void;
}) {
  const q: Question = useMemo(() => buildQuestion(item, card.mode, pool, card.memory.reps), [item, card, pool]);
  const shown = useRef(performance.now());
  const [typed, setTyped] = useState('');
  const [picked, setPicked] = useState<number | null>(null);
  const [result, setResult] = useState<{ verdict: Verdict; outcome: ReviewOutcome | null } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const say = (text: string) => void voice?.speak(text).catch(() => undefined);
  useEffect(() => {
    if (q.prompt.kind === 'AUDIO') say(q.prompt.speak);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  const submit = async (verdict: Verdict, text?: string) => {
    const ms = performance.now() - shown.current;
    setResult({ verdict, outcome: null });
    try {
      setResult({ verdict, outcome: await onAnswer(verdict, ms, text) });
    } catch {
      setResult({ verdict, outcome: null });
    }
  };
  const insert = (ch: string) => {
    const el = input.current;
    const at = el?.selectionStart ?? typed.length;
    const end = el?.selectionEnd ?? at;
    setTyped(typed.slice(0, at) + ch + typed.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + ch.length, at + ch.length);
    });
  };
  const p = q.prompt;
  return (
    <div className="learn-question">
      <div className="learn-prompt">
        {p.kind === 'WORD' && <p className="learn-word" lang="fr">{p.text}</p>}
        {p.kind === 'MEANING' && (
          <p className="learn-word">
            {p.text} <small>（{tk(`learn.pos.${p.pos}`)}）</small>
          </p>
        )}
        {p.kind === 'AUDIO' && (
          <button type="button" className="learn-word" onClick={() => say(p.speak)} aria-label={t('learn.play')}>
            🔊
          </button>
        )}
        {p.kind === 'SENTENCE' && (
          <>
            <p className="learn-word" lang="fr">{p.text}</p>
            <p>{p.translation}</p>
          </>
        )}
        <p className="note">{tk(`learn.mode.${card.mode}`)}</p>
      </div>
      {q.answer.kind === 'CHOICE' && card.mode === 'SOUND' ? (
        <div className="learn-choices">
          {q.answer.choices.map((c, i) => (
            <span key={i} className="learn-sound">
              <button type="button" onClick={() => say(c.speak ?? c.label)} aria-label={t('learn.playChoice', { n: i + 1 })}>
                🔊 {i + 1}
              </button>
              <button
                type="button"
                disabled={result !== null || voice === null}
                aria-pressed={picked === i}
                onClick={() => {
                  if (q.answer.kind !== 'CHOICE') return;
                  setPicked(i);
                  void submit(scoreChoice(i, q.answer));
                }}
              >
                {t('learn.pick', { n: i + 1 })}
              </button>
            </span>
          ))}
        </div>
      ) : q.answer.kind === 'CHOICE' ? (
        <div className="learn-choices">
          {q.answer.choices.map((c, i) => (
            <button
              key={i}
              type="button"
              disabled={result !== null}
              aria-pressed={picked === i}
              className={result ? (i === (q.answer as { correct: number }).correct ? 'right' : picked === i ? 'wrong' : '') : ''}
              onClick={() => {
                if (q.answer.kind !== 'CHOICE') return;
                setPicked(i);
                void submit(scoreChoice(i, q.answer));
              }}
            >
              {`${i + 1}. ${c.label}`}
            </button>
          ))}
        </div>
      ) : (
        <form
          className="learn-typed"
          onSubmit={(e) => {
            e.preventDefault();
            if (result || q.answer.kind !== 'TYPED') return;
            void submit(scoreTyped(typed, q.answer), typed);
          }}
        >
          <input ref={input} lang="fr" value={typed} onChange={(e) => setTyped(e.target.value)} disabled={result !== null} aria-label={t('learn.answer')} autoFocus />
          <div className="learn-accents" aria-label={t('learn.accents')}>
            {ACCENTS.map((a) => (
              <button key={a} type="button" onClick={() => insert(a)} disabled={result !== null}>
                {a}
              </button>
            ))}
          </div>
          <button type="submit" disabled={result !== null}>
            {t('learn.check')}
          </button>
        </form>
      )}
      {result && <Feedback item={item} verdict={result.verdict} outcome={result.outcome} say={voice ? say : null} />}
      <div className="learn-footer">
        <span>{t('learn.progress', { at: progress.at, of: progress.of })}</span>
        <span>{t('learn.dayPoints', { n: fmt(dayPoints), cap })}</span>
        {result ? (
          <button type="button" onClick={() => onNext(result.outcome)} autoFocus>
            {t('learn.next')}
          </button>
        ) : (
          <button type="button" onClick={onQuit}>
            {t('learn.quit')}
          </button>
        )}
      </div>
    </div>
  );
}

function Feedback({ item, verdict, outcome, say }: { item: VocabItem; verdict: Verdict; outcome: ReviewOutcome | null; say: ((text: string) => void) | null }) {
  const pos = tk(`learn.pos.${item.pos}`) + (item.gender ? `・${tk(`learn.gender.${item.gender}`)}` : '');
  return (
    <div className={`learn-feedback ${verdict.toLowerCase()}`} role="status">
      <p>
        <strong>{tk(`learn.verdict.${verdict}`)}</strong> <span lang="fr">{withArticle(item)}</span>
        {item.ipa && <> ［{item.ipa}］</>} {pos} 「{item.meanings.join('、')}」
        {item.feminine && <> {t('learn.feminine', { w: item.feminine })}</>}
      </p>
      {item.exampleFr && (
        <p>
          <span lang="fr">{item.exampleFr}</span> ― {item.exampleJa}{' '}
          {say && (
            <button type="button" onClick={() => say(item.exampleFr!)} aria-label={t('learn.playExample')}>
              🔊
            </button>
          )}
        </p>
      )}
      {item.notes && <p className="note">{item.notes}</p>}
      {outcome && <p>{outcome.earned > 0 ? t('learn.earned', { n: fmt(outcome.earned), type: outcome.type }) : outcome.points > 0 ? t('learn.capped') : t('learn.practice')}</p>}
    </div>
  );
}

function Stats({ api }: { api: LearningApi }) {
  const [s, setS] = useState<LearningStats | null>(null);
  useEffect(() => {
    void api.stats().then(setS);
  }, [api]);
  if (!s) return <p>{t('app.loading')}</p>;
  return (
    <div className="learn-stats">
      <p>{t('learn.stats.days', { n: s.daysThisMonth })}</p>
      <p>{s.retention === null ? t('learn.stats.noRetention') : t('learn.stats.retention', { n: Math.round(s.retention * 100) })}</p>
      <table>
        <caption>{t('learn.stats.learned')}</caption>
        <tbody>
          {s.learnedByCefr.map((r) => (
            <tr key={r.cefr ?? '-'}>
              <th>{r.cefr ?? t('learn.stats.userWords')}</th>
              <td>{t('learn.stats.words', { n: r.learned, of: r.total })}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table>
        <caption>{t('learn.stats.forecast')}</caption>
        <tbody>
          <tr>
            {s.dueForecast.map((n, i) => (
              <td key={i}>
                {i === 0 ? t('learn.stats.today') : t('learn.stats.inDays', { n: i })}: {n}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <table>
        <caption>{t('learn.stats.byMode')}</caption>
        <tbody>
          {s.byMode.map((m) => (
            <tr key={m.mode}>
              <th>{tk(`learn.mode.${m.mode}`)}</th>
              <td>{m.reviews === 0 ? '—' : t('learn.stats.accuracy', { n: Math.round((m.correct / m.reviews) * 100), of: m.reviews })}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Decks({ api }: { api: LearningApi }) {
  const [decks, setDecks] = useState<DeckRow[] | null>(null);
  const [name, setName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const load = () => void api.decks().then(setDecks);
  useEffect(load, [api]);
  if (!decks) return <p>{t('app.loading')}</p>;
  return (
    <div className="learn-decks">
      <ul>
        {decks.map((d) => (
          <li key={d.id}>
            <label>
              <input type="checkbox" checked={d.enabled} onChange={(e) => void api.setDeck(d.id, e.target.checked).then(load)} /> {d.name}（
              {t('learn.decks.words', { n: d.words })}）
            </label>
          </li>
        ))}
      </ul>
      <h3>{t('learn.decks.import')}</h3>
      <p className="note">{t('learn.decks.format')}</p>
      <label>
        {t('learn.decks.name')} <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        {t('learn.decks.file')}{' '}
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const r = await api.importCsv(name.trim() || f.name.replace(/\.csv$/i, ''), await readText(f));
            setMessage(
              t('learn.decks.imported', { n: r.added }) +
                (r.issues.length > 0 ? ` ${t('learn.decks.issues', { lines: r.issues.map((x) => `${x.line}（${tk(`learn.csv.${x.problem}`)}）`).join('、') })}` : ''),
            );
            e.target.value = '';
            load();
          }}
        />
      </label>
      {message && <p role="status">{message}</p>}
    </div>
  );
}

/** A file's text (FileReader: in every webview, and in the tests' DOM). */
const readText = (f: Blob) =>
  new Promise<string>((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result));
    r.onerror = () => fail(r.error);
    r.readAsText(f, 'utf-8');
  });

function Settings({ api, prefs, onPrefs }: { api: LearningApi; prefs: LearnPrefs; onPrefs: (p: LearnPrefs) => void }) {
  const [s, setS] = useState<LearningSettings | null>(null);
  useEffect(() => {
    void api.settings().then(setS);
  }, [api]);
  if (!s) return <p>{t('app.loading')}</p>;
  const save = (v: LearningSettings) => {
    setS(v);
    void api.saveSettings(v);
  };
  return (
    <div className="learn-settings">
      <label>
        {t('learn.settings.newPerDay')}{' '}
        <input type="number" min={5} max={40} value={s.newPerDay} onChange={(e) => save({ ...s, newPerDay: Math.min(40, Math.max(5, Number(e.target.value) || 5)) })} />
      </label>
      <fieldset>
        <legend>{t('learn.settings.partner')}</legend>
        <label>
          <input type="checkbox" checked={prefs.lines} onChange={(e) => onPrefs({ ...prefs, lines: e.target.checked })} /> {t('learn.settings.lines')}
        </label>
        <label>
          <input type="checkbox" checked={prefs.speak} disabled={!prefs.lines} onChange={(e) => onPrefs({ ...prefs, speak: e.target.checked })} /> {t('learn.settings.speak')}
        </label>
      </fieldset>
      <fieldset>
        <legend>{t('learn.settings.bonus')}</legend>
        {BONUS_STRENGTHS.map((b: BonusStrength) => (
          <label key={b}>
            <input type="radio" name="bonus" checked={s.bonusStrength === b} onChange={() => save({ ...s, bonusStrength: b })} /> {tk(`learn.bonus.${b}`)}
          </label>
        ))}
      </fieldset>
    </div>
  );
}
