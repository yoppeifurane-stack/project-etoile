/**
 * The match viewer (docs/06 §5, D-03: text play-by-play and a 2D field): the scoreboard, the
 * field (ball, first-down line, the drive so far), the commentary, 「このプレー」 with 「なぜ？」,
 * the speeds, the halftime panel (D-04: the only time the plan changes) and the final score.
 * The first half is played when the viewer opens; the second half when the user leaves halftime.
 * T12-06 (ADR-016): a race screen — the score and the field first, under them the latest key play
 * in a line; the commentary shows the key plays only (all of it behind a toggle); a band and a
 * sound for a touchdown, a sack, an interception, an ability's cut-in, and the MVP after the game.
 * @see docs/06_ui_ux.md §5
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { director, LAYER } from '../scene/director.ts';
import { KeyNext } from '../a11y/KeyNext.tsx';
import { useScene } from '../scene/useScene.ts';
import type { GameplanPlan, MatchFinishData, MatchStartData, PlayView } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { AbilityChip, tk } from '../players/parts.tsx';
import { Icon } from '../ui/icons/index.ts';
import { GoldMark } from '../ui/game.tsx';
import { usePortrait } from '../ui/media.ts';
import { PagedFlow, useOneScreen } from '../ui/PagedFlow.tsx';
import { MvpCard, RaceFx, raceMoment, type RaceMoment } from './RaceFx.tsx';
import { loadWatchMode, nextHighlight, saveWatchMode } from './watchMode.ts';
import { driveOf, momentumOf, resultOf, signedYards } from './matchView.ts';
import { tapProps } from '../ui/feel.ts';
import { useArt } from '../art/library.ts';
import { playVoice } from '../audio/voice.ts';
import {
  PlanFields,
  adviceText,
  applyAdvice,
  coverageLine,
  familyLine,
} from '../tactics/Gameplan.tsx';

/** The portrait screen's tabs under the field (T20-03). */
type Pane = 'drive' | 'play' | 'log';
const PANES: readonly Pane[] = ['drive', 'play', 'log'];
const PANE_ICON = { drive: 'ball', play: 'eye', log: 'list' } as const;
const PANE_LABEL = { drive: 'match.drive', play: 'match.thisPlay', log: 'match.log' } as const;

export type Speed = 'normal' | 'double' | 'fast' | 'end' | 'pause';
/** The pace switch (T12-15): ×1, ×2, ×4; 「結果だけ見る」 and the pause beside it. */
const PACES = ['normal', 'double', 'fast'] as const;
type Pace = (typeof PACES)[number];
/** Milliseconds per play (docs/06 §5.2: about 2.5 s, ×2 about 1.25 s, ×4 about 0.6 s). */
export const DELAY: Readonly<Record<Speed, number>> = {
  normal: 2500,
  double: 1250,
  fast: 600,
  end: 0,
  pause: 0,
};

/** A play's tag on its card: what kind of play (a score or a turnover first). */
export function playTag(p: Pick<PlayView, 'kind' | 'result' | 'scoreType' | 'turnover'>): string {
  if (p.scoreType === 'TOUCHDOWN') return 'TD';
  if (p.scoreType === 'SAFETY') return 'SAFETY';
  if (p.result === 'INTERCEPTION') return 'INT';
  if (p.result === 'FUMBLE' || p.turnover) return 'FUMBLE';
  if (p.result === 'SACK') return 'SACK';
  if (p.result.startsWith('PENALTY')) return 'PENALTY';
  if (p.kind === 'RUN' || p.kind === 'PASS' || p.kind === 'PUNT' || p.kind === 'FIELD_GOAL') return p.kind;
  if (p.kind === 'KICKOFF' || p.kind === 'ONSIDE_KICK' || p.kind === 'FREE_KICK') return 'KICKOFF';
  return 'OTHER';
}

/** The tag's tone: a score gold, a turnover or a sack red, the rest violet. */
const tagTone = (tag: string) => (tag === 'TD' || tag === 'FIELD_GOAL' || tag === 'SAFETY' ? 'gold' : tag === 'INT' || tag === 'FUMBLE' || tag === 'SACK' ? 'red' : 'violet');

type Phase = 'first' | 'halftime' | 'second' | 'final';

/** The game's state for the music (docs/12 §5 `matchMood`): late and close, close, ahead, behind. */
export function matchState(last: PlayView | undefined, userSide: 'HOME' | 'AWAY'): 'late' | 'close' | 'ahead' | 'behind' | 'normal' {
  if (!last) return 'normal';
  const diff = userSide === 'HOME' ? last.score.home - last.score.away : last.score.away - last.score.home;
  if (last.period >= 4 && last.clock <= 300 && Math.abs(diff) <= 8) return 'late';
  if (Math.abs(diff) <= 7) return 'close';
  return diff > 0 ? 'ahead' : 'behind';
}

const SCORE_EVENT: Readonly<Record<string, string>> = { TOUCHDOWN: 'touchdown', FIELD_GOAL: 'field_goal', SAFETY: 'safety' };

/**
 * The moments of the plays shown since the last time (docs/12 §5 `match.score`): the user's
 * touchdowns, field goals and safeties, and the user's defense taking the ball away. None when the
 * viewer jumps ahead (more than three plays at once).
 */
export function matchMoments(plays: readonly PlayView[], from: number, to: number, userSide: 'HOME' | 'AWAY'): string[] {
  if (to - from > 3) return [];
  const out: string[] = [];
  for (let i = Math.max(from, 0); i < to; i++) {
    const p = plays[i]!;
    const before = i > 0 ? plays[i - 1]!.score : { home: 0, away: 0 };
    const mine = (s: { home: number; away: number }) => (userSide === 'HOME' ? s.home : s.away);
    const ev = p.scoreType ? SCORE_EVENT[p.scoreType] : undefined;
    if (ev && mine(p.score) > mine(before)) out.push(ev);
    else if (p.turnover && p.offense !== userSide) out.push('turnover');
  }
  return out;
}

const clockText = (sec: number) =>
  `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const ordinal = (n: number) => ['1st', '2nd', '3rd', '4th'][n - 1] ?? `${n}th`;

/** 「自陣42」 / 「敵陣30」 / 「50」 from the offense's own goal line. */
export function spotText(ballOn: number): string {
  if (ballOn === 50) return t('match.mid');
  return ballOn < 50 ? t('match.own', { yd: ballOn }) : t('match.opp', { yd: 100 - ballOn });
}


/**
 * The field from the home team's left (docs/06 §5.3): 120 units wide (end zones 10 each); the
 * home team drives to the right.
 */
function Field({
  start,
  plays,
  current,
}: {
  start: MatchStartData;
  plays: readonly PlayView[];
  current: PlayView | undefined;
}) {
  const x = (p: PlayView, yd = p.ballOn) => (p.offense === 'HOME' ? 10 + yd : 110 - yd);
  const lines = Array.from({ length: 11 }, (_, i) => 10 + i * 10);
  const drive = current
    ? plays.filter(
        (p) => p.drive === current.drive && p.offense === current.offense && p.no <= current.no,
      )
    : [];
  const scrimmage = current && (current.kind === 'RUN' || current.kind === 'PASS');
  const dir = current?.offense === 'HOME' ? 1 : -1;
  return (
    <svg
      className="match-field"
      viewBox="0 0 120 34"
      role="img"
      aria-label={t('match.field')}
      preserveAspectRatio="xMidYMid meet"
    >
      <rect x="0" y="2" width="120" height="30" className="field-grass" />
      <rect x="0" y="2" width="10" height="30" fill={start.home.colors.primary} opacity="0.85" />
      <rect x="110" y="2" width="10" height="30" fill={start.away.colors.primary} opacity="0.85" />
      <text x="5" y="18" className="field-ez" transform="rotate(-90 5 17)">
        {start.home.abbr}
      </text>
      <text x="115" y="18" className="field-ez" transform="rotate(90 115 17)">
        {start.away.abbr}
      </text>
      {lines.map((l) => (
        <g key={l}>
          <line x1={l} y1="2" x2={l} y2="32" className="field-line" />
          {l > 10 && l < 110 && (
            <text x={l} y="7" className="field-num">
              {l <= 60 ? l - 10 : 110 - l}
            </text>
          )}
        </g>
      ))}
      {current && (
        <>
          {drive.length > 1 && (
            <line x1={x(drive[0]!)} y1="22" x2={x(current)} y2="22" className="field-drive" />
          )}
          {scrimmage && current.ballOn + current.distance <= 100 && (
            <line
              x1={x(current, current.ballOn + current.distance)}
              y1="2"
              x2={x(current, current.ballOn + current.distance)}
              y2="32"
              className="field-first"
            />
          )}
          <line x1={x(current)} y1="2" x2={x(current)} y2="32" className="field-los" />
          {scrimmage && current.yards !== 0 && (
            <line
              x1={x(current)}
              y1="17"
              x2={x(current) + dir * current.yards}
              y2="17"
              className="field-gain"
              markerEnd="url(#arrow)"
            />
          )}
          <ellipse cx={x(current)} cy="17" rx="1.6" ry="1" className="field-ball" />
        </>
      )}
      <defs>
        <marker
          id="arrow"
          viewBox="0 0 6 6"
          refX="5"
          refY="3"
          markerWidth="4"
          markerHeight="4"
          orient="auto"
        >
          <path d="M0,0 L6,3 L0,6 z" className="field-arrow" />
        </marker>
      </defs>
    </svg>
  );
}

/** A play as a white card (T12-15): its tag, the line, the yards; a tap opens 「このプレー」. */
function PlayCard({ p, onOpen }: { p: PlayView; onOpen: () => void }) {
  const tag = playTag(p);
  const gain = (p.kind === 'RUN' || p.kind === 'PASS') && p.result !== 'INTERCEPTION';
  return (
    <button type="button" onClick={onOpen}>
      <span className={`play-tag tone-${tagTone(tag)}`}>{t(`match.tag.${tag}` as MessageKey)}</span>
      <span className="play-text">{p.text}</span>
      {gain && (
        <span className={`play-yd ds-num${p.yards < 0 ? ' loss' : ''}`}>
          {t('match.yards', { yards: signedYards(p.yards) })}
        </span>
      )}
    </button>
  );
}

/** 「このプレー」 and 「なぜ？」 (docs/06 §5.4). */
export function ThisPlay({ p }: { p: PlayView | undefined }) {
  const [details, setDetails] = useState(false);
  if (!p) return <p className="help">{t('match.noPlay')}</p>;
  const resultLine = [
    tk(`result.${p.result}`),
    p.kind === 'RUN' || p.kind === 'PASS' ? t('match.yards', { yards: signedYards(p.yards) }) : '',
    p.firstDown && !p.scoreType ? t('match.firstDown') : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="this-play">
      {(p.offCall || p.defCall) && (
        <p>
          {p.offCall && t('match.offCall', { call: p.offCall })}
          {p.offCall && p.defCall && '　'}
          {p.defCall && t('match.defCall', { call: p.defCall })}
          {p.blitz && t('match.blitz')}
        </p>
      )}
      <p>{t('match.resultLine', { result: resultLine })}</p>
      {(p.decisive || p.factors.length > 0) && (
        // The reasons folded (T20-03): the result first; 「なぜ？」 opens the checks and what moved them.
        <details className="why" data-analysis="" open={details} onToggle={(e) => setDetails(e.currentTarget.open)}>
          <summary>{t('match.why')}</summary>
          {p.decisive && (
            <p>
              {t('match.decisive', {
                check: tk(`check.${p.decisive.check}`),
                pct: Math.round(p.decisive.p * 100),
              })}
            </p>
          )}
          {p.factors.length > 0 && (
            <ul className="factors">
              {p.factors.map((f) => (
                <li
                  key={f.label}
                  className={`${f.logit >= 0 ? 'plus' : 'minus'}${f.rarity ? ` ability-${f.rarity}` : ''}`}
                >
                  {f.logit >= 0 ? '＋' : '－'}
                  {f.label}
                </li>
              ))}
            </ul>
          )}
          {p.checks.length > 1 && (
            <ul className="checks">
              {p.checks.map((c) => (
                <li key={c.check}>
                  {t('match.decisive', {
                    check: tk(`check.${c.check}`),
                    pct: Math.round(c.p * 100),
                  })}
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
      {p.abilities.length > 0 && (
        <div className="play-abilities" aria-label={t('match.abilities')}>
          {p.abilities.map((a) => (
            <span key={`${a.player}-${a.nameJa}`}>
              {a.player} <AbilityChip a={a} />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Halftime({
  start,
  plan,
  setPlan,
  busy,
  onGo,
}: {
  start: MatchStartData;
  plan: GameplanPlan;
  setPlan: (p: GameplanPlan) => void;
  busy: boolean;
  /** Without it the button is outside (a portrait screen's bar at the foot). */
  onGo?: () => void;
}) {
  const h = start.halftime;
  const all = [...h.players, ...h.oppPlayers];
  return (
    <section className="halftime card" aria-label={t('match.halftime')}>
      <h3>{t('match.halftime')}</h3>
      <p className="help">{t('match.halftimeHelp')}</p>
      <p>
        {t('match.ht.oppOffense', {
          run: Math.round(h.oppOffense.runPct),
          families: familyLine(h.oppOffense, 3),
        })}
      </p>
      <p>
        {t('match.ht.oppDefense', {
          coverages: coverageLine(h.oppDefense, start.coverages),
          blitz: Math.round(h.oppDefense.blitzPct),
        })}
      </p>
      <p>
        {h.ownFamilies.length === 0
          ? t('match.ht.noWeak')
          : t('match.ht.weak', {
              list: h.ownFamilies
                .slice(0, 2)
                .map((f) =>
                  t('match.ht.weakItem', {
                    family: tk(`family.${f.family}`),
                    pct: Math.round(f.successPct),
                    n: f.plays,
                  }),
                )
                .join(' / '),
            })}
      </p>
      <p>
        {h.tired.length === 0
          ? t('match.ht.noTired')
          : t('match.ht.tired', {
              list: h.tired.map((x) => `${x.label} ${x.energy}`).join(' / '),
            })}
      </p>
      <div className="gp-advice">
        <strong>{t('match.ht.advice')}</strong>
        {h.advice.length === 0 ? (
          <span> {t('match.ht.noAdvice')}</span>
        ) : (
          <ol>
            {h.advice.slice(0, 3).map((a) => (
              <li key={a.id}>{adviceText(a, all)}</li>
            ))}
          </ol>
        )}
        <button
          type="button"
          disabled={h.advice.length === 0}
          {...tapProps({ disabled: h.advice.length === 0, onClick: () => setPlan(h.advice.slice(0, 3).reduce(applyAdvice, plan)) })}
        >
          {t('match.ht.apply')}
        </button>
      </div>
      <PlanFields plan={plan} onChange={setPlan} players={h.players} oppPlayers={h.oppPlayers} />
      {onGo && (
        <div className="toolbar">
          <button type="button" className="primary" data-primary="" disabled={busy} {...tapProps({ disabled: busy, onClick: onGo }, 'decide')}>
            {t('match.ht.secondHalf')}
          </button>
        </div>
      )}
    </section>
  );
}

/** How many of the drive's plays the drive pane shows (the newest first). */
const DRIVE_ROWS = 4;

/** The momentum as a bar from the middle (T20-03): to the user's side when it leans her way. */
function Momentum({ value, user, opp }: { value: number; user: string; opp: string }) {
  const side = value > 0 ? 'up' : value < 0 ? 'down' : 'even';
  return (
    <div className="momentum" role="meter" aria-label={t('match.momentum')} aria-valuemin={-100} aria-valuemax={100} aria-valuenow={value} aria-valuetext={t(`match.momentum.${side}`)}>
      <span className="momentum-team">{opp}</span>
      <span className="momentum-track">
        <span className={`momentum-fill ${side}`} style={{ ['--m' as string]: `${Math.abs(value) / 2}%` }} />
      </span>
      <span className="momentum-team">{user}</span>
    </div>
  );
}

export function MatchViewer({
  start,
  onFinish,
  onClose,
  onReport,
  initialSpeed,
}: {
  start: MatchStartData;
  /** Plays the second half with the (changed) plan and saves the game. */
  onFinish: (plan: GameplanPlan | undefined) => Promise<MatchFinishData>;
  onClose: () => void;
  /** Opens the saved game's result (T3-10). */
  onReport?: () => void;
  /** The speed to open at; absent: the kept mode's (the result only opens at the end). */
  initialSpeed?: Speed;
}) {
  const finalBox = useRef<HTMLElement>(null);
  // How the GM watches (T20-02): the highlights by default, every play, or the result; kept on the device.
  const kept = useMemo(() => loadWatchMode(), []);
  const [mode, setMode] = useState<'HIGHLIGHTS' | 'ALL'>(kept === 'ALL' ? 'ALL' : 'HIGHLIGHTS');
  initialSpeed ??= kept === 'RESULT' ? 'end' : 'normal';
  const [plays, setPlays] = useState<readonly PlayView[]>(start.plays);
  const [shown, setShown] = useState(0);
  const [speed, setSpeed] = useState<Speed>(initialSpeed);
  // The pace to go back to after the pause.
  const [pace, setPace] = useState<Pace>(PACES.includes(initialSpeed as Pace) ? (initialSpeed as Pace) : 'normal');
  const [phase, setPhase] = useState<Phase>('first');
  const lib = useArt();
  const [selected, setSelected] = useState<number | null>(null);
  const [plan, setPlan] = useState(start.halftime.plan);
  const [finish, setFinish] = useState<MatchFinishData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A portrait screen (ADR-015, T10-09): one screen — the score, the field, this play or the
  // commentary (a tab), and the speeds (or the one next step) at the foot; nothing scrolls.
  const portrait = usePortrait();
  useOneScreen(portrait);
  // T20-03: the drive first (its plays and the momentum), this play, the commentary.
  const [pane, setPane] = useState<Pane>('drive');
  // T12-06: the commentary's key plays only, or all of it; the moment over the field.
  const full = mode === 'ALL';
  const [moment, setMoment] = useState<RaceMoment | null>(null);
  const momentFrom = useRef(0);
  useEffect(() => {
    const m = speed === 'end' ? null : raceMoment(plays, full ? momentFrom.current : Math.max(momentFrom.current, shown - 1), shown);
    momentFrom.current = shown;
    if (m) setMoment(m);
  }, [plays, shown, speed]);

  // Reveal the plays at the chosen pace; stop at halftime and at the end.
  useEffect(() => {
    if (phase === 'halftime' || phase === 'final') return;
    if (shown >= plays.length) {
      setPhase(phase === 'first' ? 'halftime' : 'final');
      return;
    }
    if (speed === 'pause') return;
    if (speed === 'end') {
      setShown(plays.length);
      return;
    }
    // The highlights mode goes from one highlight to the next; the plays between fold into a line.
    const id = setTimeout(() => setShown(full ? shown + 1 : nextHighlight(plays, shown)), DELAY[speed]);
    return () => clearTimeout(id);
  }, [phase, shown, plays, speed, full]);

  const secondHalf = async () => {
    setBusy(true);
    setError(null);
    try {
      const changed = JSON.stringify(plan) !== JSON.stringify(start.halftime.plan);
      const f = await onFinish(changed ? plan : undefined);
      setFinish(f);
      setPlays((p) => [...p, ...f.plays]);
      setPhase('second');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const visible = plays.slice(0, shown);
  const last = visible.at(-1);
  const current = selected !== null ? visible.find((p) => p.no === selected) : last;
  const score = last?.score ?? { home: 0, away: 0 };
  /** The latest key play (the line under the field). */
  const headline = useMemo(() => [...visible].reverse().find((p) => p.highlight) ?? last, [visible, last]);
  const club = (side: 'HOME' | 'AWAY') => (side === 'HOME' ? start.home : start.away);
  const drive = useMemo(() => driveOf(visible), [visible]);
  const big = last ? resultOf(last) : undefined;
  const log = useMemo(() => {
    // Newest first; in key-play mode the other plays fold into one line.
    type Row = { kind: 'play'; p: PlayView } | { kind: 'fold'; n: number; at: number };
    const rows: Row[] = [];
    let fold = 0;
    visible.forEach((p, i) => {
      if (!full && !p.highlight) {
        fold++;
        return;
      }
      if (fold) rows.push({ kind: 'fold', n: fold, at: i });
      fold = 0;
      rows.push({ kind: 'play', p });
    });
    if (fold) rows.push({ kind: 'fold', n: fold, at: visible.length });
    return rows.reverse();
  }, [visible, full]);

  const userScore = start.userSide === 'HOME' ? score.home : score.away;
  const oppScore = start.userSide === 'HOME' ? score.away : score.home;

  // The scene (docs/12 §5): the match, then its end; the moments as they are shown.
  const finalDiff = finish ? (start.userSide === 'HOME' ? finish.final.home - finish.final.away : finish.final.away - finish.final.home) : 0;
  const result = finish ? (finalDiff > 0 ? 'W' : finalDiff < 0 ? 'L' : 'T') : undefined;
  const ended = phase === 'final' && finish !== null;
  useScene(ended ? 'match.end' : 'match', { time: 'night', weather: 'clear', state: matchState(last, start.userSide), result }, LAYER.match);
  const cued = useRef(shown);
  useEffect(() => {
    for (const event of matchMoments(plays, full || speed === 'end' ? cued.current : Math.max(cued.current, shown - 1), shown, start.userSide)) director.cue('match.score', { event });
    cued.current = shown;
  }, [plays, shown, start.userSide, full, speed]);
  useEffect(() => {
    if (ended && result) director.cue('match.end', { outcome: result === 'W' ? 'win' : result === 'L' ? 'loss' : 'tie' });
  }, [ended, result]);

  const off = phase === 'halftime';
  const speeds = phase !== 'final' && (
    <div className="match-speeds" role="group" aria-label={t('match.speed')}>
      <span className="ds-seg violet match-paces">
        {PACES.map((sp) => (
          <button
            key={sp}
            type="button"
            className="ds-seg-btn"
            aria-pressed={speed === sp}
            disabled={off}
            {...tapProps({
              disabled: off,
              onClick: () => {
                setSpeed(sp);
                setPace(sp);
                setSelected(null);
                saveWatchMode(mode);
              },
            })}
          >
            {t(`match.speed.${sp}`)}
          </button>
        ))}
      </span>
      <button
        type="button"
        className="ds-picker-round match-pause"
        aria-label={t('match.speed.pause')}
        aria-pressed={speed === 'pause'}
        disabled={off}
        {...tapProps({ disabled: off, onClick: () => setSpeed(speed === 'pause' ? pace : 'pause') })}
      >
        <Icon name={speed === 'pause' ? 'play' : 'pause'} size={20} />
      </button>
      <button
        type="button"
        className="ds-btn secondary match-end"
        aria-pressed={speed === 'end'}
        disabled={off}
        {...tapProps({
          disabled: off,
          onClick: () => {
            setSpeed('end');
            saveWatchMode('RESULT');
          },
        })}
      >
        <span className="ds-btn-label">
          <Icon name="finish" size={18} /> {t('match.speed.end')}
        </span>
      </button>
    </div>
  );
  const finalButtons = (
    <div className="toolbar match-final-actions">
      {onReport && (
        <button type="button" className="primary" data-primary="" {...tapProps({ onClick: onReport }, 'decide')}>
          <Icon name="list" size={20} /> {t('match.toReport')}
        </button>
      )}
      <button type="button" className={onReport ? undefined : 'primary'} data-primary={onReport ? undefined : ''} {...tapProps({ onClick: onClose }, onReport ? 'tap' : 'decide')}>
        <Icon name="home" size={20} /> {t('match.back')}
      </button>
    </div>
  );
  const columns = (
    <div className={`match-columns pane-${pane}`}>
      <section className="match-drive" aria-label={t('match.drive')}>
        <h3>{t('match.drive')}</h3>
        <Momentum value={momentumOf(visible, start.userSide)} user={club(start.userSide).abbr} opp={club(start.userSide === 'HOME' ? 'AWAY' : 'HOME').abbr} />
        {drive.length > 0 && (
          <>
            <p className="drive-head">
              {t('match.driveOf', { team: club(drive[0]!.offense).abbr, n: drive.length, yards: signedYards(drive.at(-1)!.ballOn + (drive.at(-1)!.kind === 'RUN' || drive.at(-1)!.kind === 'PASS' ? drive.at(-1)!.yards : 0) - drive[0]!.ballOn) })}
            </p>
            <ol className="drive-plays">
              {drive.slice(-DRIVE_ROWS).reverse().map((p) => (
                <li key={p.no} className={`play-card${current?.no === p.no ? ' selected' : ''}`}>
                  <PlayCard
                    p={p}
                    onOpen={() => {
                      setSelected(p.no);
                      setPane('play');
                    }}
                  />
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
      <section className="match-log" aria-label={t('match.log')}>
        <h3>
          {t('match.log')}
          <button
            type="button"
            className="match-log-toggle"
            aria-pressed={full}
            {...tapProps({
              onClick: () => {
                const m = full ? 'HIGHLIGHTS' : 'ALL';
                setMode(m);
                saveWatchMode(m);
              },
            })}
          >
            {t(full ? 'match.keyLog' : 'match.fullLog')}
          </button>
        </h3>
        <ol role="log">
          {log.map((r) =>
            r.kind === 'fold' ? (
              <li key={`fold-${r.at}`} className="fold">
                {t('match.collapsed', { n: r.n })}
              </li>
            ) : (
              <li key={r.p.no} className={`play-card${r.p.key ? ' key' : ''}${current?.no === r.p.no ? ' selected' : ''}`}>
                <PlayCard
                  p={r.p}
                  onOpen={() => {
                    setSelected(r.p.no);
                    if (portrait) setPane('play');
                  }}
                />
              </li>
            ),
          )}
        </ol>
      </section>
      <section className="match-detail" aria-label={t('match.thisPlay')}>
        <h3>{t('match.thisPlay')}</h3>
        <ThisPlay key={current?.no ?? 0} p={current} />
      </section>
    </div>
  );
  const outcome = userScore > oppScore ? 'win' : userScore < oppScore ? 'loss' : 'tie';
  // Her imported voice at the result (T21-04, docs/12 §10.4): a win's, else the MVP's; one at a time.
  const showFinal = phase === 'final' && Boolean(finish);
  useEffect(() => {
    if (!showFinal || !finish) return;
    const won = outcome === 'win' && finish.voiceKey ? playVoice(lib, finish.voiceKey, 'win') : false;
    if (!won && finish.mvp?.contentKey) playVoice(lib, finish.mvp.contentKey, 'mvp');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showFinal]);
  const final = phase === 'final' && finish && (
    // The result first, as a band across the card (T11-11): a win gold and shining, a loss quiet.
    <section ref={finalBox} className={`final card ${outcome}`} aria-label={t('match.final')}>
      <KeyNext box={finalBox} onNext={onReport ?? onClose} />
      <h3>{t(finish.overtime ? 'match.finalOt' : 'match.final')}</h3>
      <p className={`final-banner ${outcome}`}>
        {outcome === 'win' && (
          <span className="final-sparkle" aria-hidden="true">
            <Icon name="sparkle" size={22} />
          </span>
        )}
        <span className="final-result">{t(outcome === 'win' ? 'match.win' : outcome === 'loss' ? 'match.loss' : 'match.tie')}</span>
        {outcome === 'win' && (
          <span className="final-sparkle" aria-hidden="true">
            <Icon name="sparkle" size={22} />
          </span>
        )}
      </p>
      {finish.mvp && <MvpCard mvp={finish.mvp} club={club(finish.mvp.side)} />}
      <p className={`final-score ${outcome}`}>
        <span>{start.home.abbr}</span> <strong>{finish.final.home}</strong> <span aria-hidden="true">―</span>{' '}
        <strong>{finish.final.away}</strong> <span>{start.away.abbr}</span>
      </p>
      {finish.others.length > 0 && (
        <>
          <h4>{t('match.others')}</h4>
          <ul className="others">
            {finish.others.map((g) => (
              <li key={`${g.home}-${g.away}`}>
                {g.away} {g.awayScore} @ {g.home} {g.homeScore}
              </li>
            ))}
          </ul>
        </>
      )}
      {!portrait && finalButtons}
    </section>
  );

  return (
    <section className={`match${portrait ? ' match-one' : ''}`} aria-label={t('match.heading')}>
      <header className="scoreboard ds-scoreboard" aria-live="polite">
        <div className="sb-row">
          {(['HOME', 'AWAY'] as const).map((side) => {
            const team = (
              <span key={`${side}-team`} className={`sb-team ${side.toLowerCase()}`} style={{ ['--club' as string]: club(side).colors.primary }}>
                {last?.offense === side && (
                  <span className="sb-ball" aria-label={t('match.offense', { team: club(side).abbr })} role="img">
                    <Icon name="ball" size={14} />
                  </span>
                )}
                {club(side).abbr}
              </span>
            );
            const num = (
              <strong key={`${side}-score`} className="sb-score ds-num">
                {side === 'HOME' ? score.home : score.away}
              </strong>
            );
            return side === 'HOME' ? [team, num, <span key="dash" className="sb-dash" aria-hidden="true">―</span>] : [num, team];
          })}
        </div>
        {last && (
          <div className="sb-situation">
            <span className="sb-clock ds-num">
              {last.period > 4
                ? t('match.ot', { clock: clockText(last.clock) })
                : t('match.quarter', { q: last.period, clock: clockText(last.clock) })}
            </span>
            {(last.kind === 'RUN' || last.kind === 'PASS') && (
              <>
                <span className="sb-down ds-num">
                  {t('match.downDistance', {
                    down: ordinal(last.down),
                    distance: last.ballOn + last.distance >= 100 ? t('match.goal') : last.distance,
                  })}
                </span>
                <GoldMark className="sb-spot">
                  {club(last.offense).abbr} {spotText(last.ballOn)}
                </GoldMark>
              </>
            )}
          </div>
        )}
      </header>
      <div className="match-stage">
        <Field start={start} plays={visible} current={current} />
        {/* A new moment is a new element (T12-11): its animation starts again, not left at its end. */}
        {moment && phase !== 'final' && (
          <RaceFx key={moment.key} moment={moment} faces={start.faces} clubs={{ HOME: start.home, AWAY: start.away }} userSide={start.userSide} onDone={() => setMoment(null)} />
        )}
      </div>
      {big && phase !== 'final' && (
        // The last play's result in big words and its colour (T20-03): a score gold, a turnover red, a gain green.
        <p className={`match-big tone-${big.tone}`} aria-live="polite">
          {t(`match.big.${big.key}` as MessageKey, { yards: big.yards === undefined ? '' : signedYards(big.yards) })}
        </p>
      )}
      {headline && phase !== 'final' && (
        // The latest key play as a white card (T12-15): its tag, the line, the yards.
        <div className={`match-headline play-card key${headline.scoreType ? ' scored' : ''}`} role="log" aria-label={t('match.log')}>
          <PlayCard
            p={headline}
            onOpen={() => {
              setSelected(headline.no);
              setPane('play');
            }}
          />
        </div>
      )}
      {portrait ? (
        <>
          {(phase === 'first' || phase === 'second') && (
            <div className="match-panes" role="tablist" aria-label={t('match.panes')}>
              {PANES.map((k) => (
                <button key={k} type="button" role="tab" aria-selected={pane === k} {...tapProps({ onClick: () => setPane(k) })}>
                  <Icon name={PANE_ICON[k]} size={18} /> {t(PANE_LABEL[k])}
                </button>
              ))}
            </div>
          )}
          <PagedFlow enabled className="match-pane">
            {phase === 'halftime' ? <Halftime start={start} plan={plan} setPlan={setPlan} busy={busy} /> : phase === 'final' ? final : columns}
          </PagedFlow>
          {phase === 'halftime' ? (
            <div className="toolbar match-final-actions">
              <button type="button" className="primary" data-primary="" disabled={busy} {...tapProps({ disabled: busy, onClick: secondHalf }, 'decide')}>
                <Icon name="next" size={20} /> {t('match.ht.secondHalf')}
              </button>
            </div>
          ) : phase === 'final' ? (
            finish && finalButtons
          ) : (
            speeds
          )}
        </>
      ) : (
        <>
          {columns}
          {speeds}
          {phase === 'halftime' && <Halftime start={start} plan={plan} setPlan={setPlan} busy={busy} onGo={secondHalf} />}
          {final}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
