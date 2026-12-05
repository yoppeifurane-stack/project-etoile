/**
 * The game plan (docs/06 §4.6, docs/02 §9.4): the next opponent's tendencies and the coach's
 * recommendations on top, the offensive and defensive settings below, and the coach's expected call
 * mix for the plan being edited (the engine's coaches asked outside a match, updated at once).
 * Saved as the standing plan or as the plan for this opponent.
 * @see docs/06_ui_ux.md §4.6
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../ui/icons/index.ts';
import type { Advice, DefensePreview, OffensePreview } from '@etoile/core';
import type { GameplanData, GameplanPlan, GameplanPlayer } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';

const BLITZ = [0.1, 0.22, 0.35, 0.5] as const;
const BLITZ_KEY: Readonly<Record<number, string>> = {
  0.1: 'LOW',
  0.22: 'STANDARD',
  0.35: 'HIGH',
  0.5: 'MAX',
};
const ROTATION = ['STARS', 'STANDARD', 'ROTATE'] as const;
const FEATURED_POS = new Set(['WR', 'TE', 'RB', 'FB']);
const SPY_POS = new Set(['ILB', 'OLB', 'S']);

export const playerLabel = (p: GameplanPlayer) =>
  `${p.jersey !== undefined ? `#${p.jersey} ` : ''}${p.name}（${p.position}）`;

/** Applies a recommendation to a plan. */
export function applyAdvice(plan: GameplanPlan, a: Advice): GameplanPlan {
  return {
    ...plan,
    plan: { ...plan.plan, ...a.plan },
    defensePlan: { ...plan.defensePlan, ...a.defensePlan },
  };
}

/** The text of a recommendation. */
export function adviceText(a: Advice, players: readonly GameplanPlayer[]): string {
  const p = players.find((x) => x.id === a.player);
  return tk(`advice.${a.id}`, {
    player: p ? playerLabel(p) : '',
    ratio: a.plan?.passRatio ?? '',
  });
}

/** 「Cover 3 42% / Cover 1 25%」 */
export const coverageLine = (d: DefensePreview, names: Readonly<Record<string, string>>, n = 3) =>
  d.coverages
    .slice(0, n)
    .map((x) => `${names[x.coverage] ?? x.coverage} ${Math.round(x.pct)}%`)
    .join(' / ');
export const familyLine = (o: OffensePreview, n = 5) =>
  o.families
    .slice(0, n)
    .map((x) => `${tk(`family.${x.family}`)} ${Math.round(x.pct)}%`)
    .join('・');

export function Choice<T extends string | number>({
  label,
  value,
  options,
  text,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly T[];
  text: (v: T) => string;
  onChange: (v: T) => void;
}) {
  return (
    <label className="gp-row">
      <span>{label}</span>
      <select
        value={String(value)}
        onChange={(e) => onChange(options.find((o) => String(o) === e.target.value)!)}
      >
        {options.map((o) => (
          <option key={String(o)} value={String(o)}>
            {text(o)}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * The plan's offensive and defensive settings (the game plan screen, and the halftime panel
 * without the rotation: docs/06 §5.5).
 */
export function PlanFields({
  plan,
  onChange,
  players,
  oppPlayers,
  rotation = false,
}: {
  plan: GameplanPlan;
  onChange: (plan: GameplanPlan) => void;
  /** Own players (featured, spy). */
  players: readonly GameplanPlayer[];
  /** The opponent's players shown (shadow). */
  oppPlayers: readonly GameplanPlayer[];
  /** Show the rotation settings (not changeable at halftime). */
  rotation?: boolean;
}) {
  const setPlan = (f: (p: GameplanPlan) => GameplanPlan) => onChange(f(plan));
  const setO = (x: Partial<GameplanPlan['plan']>) =>
    setPlan((p) => ({ ...p, plan: { ...p.plan, ...x } }));
  const setD = (x: Partial<GameplanPlan['defensePlan']>) =>
    setPlan((p) => ({ ...p, defensePlan: { ...p.defensePlan, ...x } }));
  /** Sets or clears the shadow / spy (absent = off). */
  const setOptional = (key: 'cbShadow' | 'qbSpy', v: string) =>
    setPlan((p) => {
      const rest = { ...p.defensePlan };
      delete rest[key];
      return { ...p, defensePlan: v ? { ...rest, [key]: v } : rest };
    });
  const featuredPool = useMemo(
    () => players.filter((p) => FEATURED_POS.has(p.position)),
    [players],
  );
  const spyPool = useMemo(() => players.filter((p) => SPY_POS.has(p.position)), [players]);
  const oppWrs = oppPlayers.filter((p) => p.position === 'WR');
  const { plan: o, defensePlan: d } = plan;
  const featured = [o.featured[0] ?? '', o.featured[1] ?? ''];
  const setFeatured = (k: 0 | 1, id: string) => {
    const f = [...featured];
    f[k] = id;
    setO({ featured: [...new Set(f.filter((x) => x !== ''))] });
  };
  return (
    <div className="gp-columns">
      <fieldset>
        <legend>{t('gameplan.offense')}</legend>
        <label className="gp-row">
          <span>{t('gameplan.passRatio')}</span>
          <input
            type="range"
            min={30}
            max={70}
            step={1}
            value={o.passRatio}
            aria-label={t('gameplan.passRatio')}
            onChange={(e) => setO({ passRatio: Number(e.target.value) })}
          />
          <span className="gp-value">
            {t('gameplan.ratioValue', { run: 100 - o.passRatio, pass: o.passRatio })}
          </span>
        </label>
        <Choice
          label={t('gameplan.tempo')}
          value={o.tempo}
          options={['SLOW', 'NORMAL', 'HURRY'] as const}
          text={(v) => tk(`gameplan.tempo.${v}`)}
          onChange={(v) => setO({ tempo: v })}
        />
        <Choice
          label={t('gameplan.aggression')}
          value={o.aggression}
          options={['CAUTIOUS', 'STANDARD', 'AGGRESSIVE'] as const}
          text={(v) => tk(`gameplan.aggression.${v}`)}
          onChange={(v) => setO({ aggression: v })}
        />
        <Choice
          label={t('gameplan.deepShots')}
          value={o.deepShots}
          options={['LOW', 'STANDARD', 'HIGH'] as const}
          text={(v) => tk(`gameplan.level.${v}`)}
          onChange={(v) => setO({ deepShots: v })}
        />
        {([0, 1] as const).map((k) => (
          <label key={k} className="gp-row">
            <span>{t('gameplan.featured', { n: k + 1 })}</span>
            <select value={featured[k]} onChange={(e) => setFeatured(k, e.target.value)}>
              <option value="">{t('gameplan.none')}</option>
              {featuredPool.map((p) => (
                <option key={p.id} value={p.id} disabled={featured[1 - k] === p.id}>
                  {playerLabel(p)}
                </option>
              ))}
            </select>
          </label>
        ))}
        <Choice
          label={t('gameplan.qbDiscretion')}
          value={o.qbDiscretion}
          options={['LOW', 'STANDARD', 'HIGH'] as const}
          text={(v) => tk(`gameplan.level.${v}`)}
          onChange={(v) => setO({ qbDiscretion: v })}
        />
        {rotation && (
          <Choice
            label={t('gameplan.rotationOffense')}
            value={plan.rotation.offense}
            options={ROTATION}
            text={(v) => tk(`gameplan.rotation.${v}`)}
            onChange={(v) => setPlan((p) => ({ ...p, rotation: { ...p.rotation, offense: v } }))}
          />
        )}
      </fieldset>
      <fieldset>
        <legend>{t('gameplan.defense')}</legend>
        <Choice
          label={t('gameplan.blitz')}
          value={d.blitzRate}
          options={BLITZ}
          text={(v) => tk(`gameplan.blitz.${BLITZ_KEY[v]}`)}
          onChange={(v) => setD({ blitzRate: v })}
        />
        <Choice
          label={t('gameplan.coverage')}
          value={d.coverageLean}
          options={['MAN', 'BALANCED', 'ZONE'] as const}
          text={(v) => tk(`gameplan.coverage.${v}`)}
          onChange={(v) => setD({ coverageLean: v })}
        />
        <Choice
          label={t('gameplan.shell')}
          value={d.shellLean}
          options={['SINGLE_HIGH', 'BALANCED', 'TWO_HIGH'] as const}
          text={(v) => tk(`gameplan.shell.${v}`)}
          onChange={(v) => setD({ shellLean: v })}
        />
        <Choice
          label={t('gameplan.baseFront')}
          value={d.baseFront}
          options={['BASE_43', 'BASE_34'] as const}
          text={(v) => tk(`gameplan.front.${v}`)}
          onChange={(v) => setD({ baseFront: v })}
        />
        <label className="gp-row">
          <span>{t('gameplan.shadow')}</span>
          <select
            value={d.cbShadow ?? ''}
            aria-label={t('gameplan.shadow')}
            onChange={(e) => setOptional('cbShadow', e.target.value)}
          >
            <option value="">{t('gameplan.off')}</option>
            {d.cbShadow && !oppWrs.some((p) => p.id === d.cbShadow) && (
              <option value={d.cbShadow}>{t('gameplan.otherPlayer')}</option>
            )}
            {oppWrs.map((p) => (
              <option key={p.id} value={p.id}>
                {t('gameplan.shadowOn', { player: playerLabel(p) })}
              </option>
            ))}
          </select>
        </label>
        <label className="gp-row">
          <span>{t('gameplan.spy')}</span>
          <select
            value={d.qbSpy ?? ''}
            aria-label={t('gameplan.spy')}
            onChange={(e) => setOptional('qbSpy', e.target.value)}
          >
            <option value="">{t('gameplan.off')}</option>
            {spyPool.map((p) => (
              <option key={p.id} value={p.id}>
                {playerLabel(p)}
              </option>
            ))}
          </select>
        </label>
        <p className="help">{t('gameplan.manOnly')}</p>
        {rotation && (
          <Choice
            label={t('gameplan.rotationDefense')}
            value={plan.rotation.defense}
            options={ROTATION}
            text={(v) => tk(`gameplan.rotation.${v}`)}
            onChange={(v) => setPlan((p) => ({ ...p, rotation: { ...p.rotation, defense: v } }))}
          />
        )}
      </fieldset>
    </div>
  );
}

export function Gameplan({
  data,
  onPreview,
  onSave,
}: {
  data: GameplanData;
  /** The expected calls of a plan. */
  onPreview: (plan: GameplanPlan) => Promise<GameplanData['preview']>;
  /** Saves (for this opponent, or as the standing plan); resolves with the new data. */
  onSave: (plan: GameplanPlan, forOpponent: boolean) => Promise<GameplanData>;
}) {
  const [saved, setSaved] = useState(data.plan);
  const [plan, setPlan] = useState(data.plan);
  const [preview, setPreview] = useState(data.preview);
  const [forOpponent, setForOpponent] = useState(data.forOpponent);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(plan) !== JSON.stringify(saved);
  const asked = useRef(0);
  const opp = data.opponent;
  const names = data.coverages;

  // The expected calls follow the plan (the latest answer wins).
  useEffect(() => {
    if (JSON.stringify(plan) === JSON.stringify(data.plan)) {
      setPreview(data.preview);
      return;
    }
    const n = ++asked.current;
    onPreview(plan).then(
      (p) => n === asked.current && setPreview(p),
      () => {},
    );
  }, [plan, data, onPreview]);

  const advice = data.advice.slice(0, 3);
  const save = async (toOpponent: boolean) => {
    setBusy(true);
    try {
      const d = await onSave(plan, toOpponent);
      setSaved(d.plan);
      setPlan(d.plan);
      setForOpponent(d.forOpponent);
      setMessage(t('gameplan.saved'));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="gameplan" aria-label={t('gameplan.heading')}>
      <h2>{t('gameplan.heading')}</h2>
      {opp ? (
        <div className="gp-opponent">
          <h3>
            {t('gameplan.opponent', {
              turn: opp.turnCode,
              venue: t(opp.venue === 'HOME' ? 'gameplan.home' : 'gameplan.away'),
              name: opp.club.name,
            })}
          </h3>
          {/* The opponent's habits in big numbers (T10-09); the lines below say the same. */}
          <div className="big-tiles" aria-hidden="true">
            <span className="big-tile">
              <Icon name="dash" size={18} />
              <small>{t('gameplan.tile.run')}</small>
              <b>{Math.round(opp.offense.runPct)}%</b>
            </span>
            <span className="big-tile">
              <Icon name="arm" size={18} />
              <small>{t('gameplan.tile.thirdPass')}</small>
              <b>{Math.round(opp.offense.passThirdPct)}%</b>
            </span>
            <span className="big-tile">
              <Icon name="rush" size={18} />
              <small>{t('gameplan.tile.blitz')}</small>
              <b>{Math.round(opp.defense.blitzPct)}%</b>
            </span>
          </div>
          <p>
            {t('gameplan.oppDefense', {
              coverages: coverageLine(opp.defense, names),
              blitz: Math.round(opp.defense.blitzPct),
              third: Math.round(opp.defense.blitzThirdPct),
            })}
          </p>
          <p>
            {t('gameplan.oppOffense', {
              run: Math.round(opp.offense.runPct),
              third: Math.round(opp.offense.passThirdPct),
            })}
          </p>
          <p>
            {t('gameplan.watch')}{' '}
            {opp.keyPlayers
              .map((id) => opp.players.find((p) => p.id === id)!)
              .map(
                (p) =>
                  `${p.position} ${p.name}${p.abilities.length ? `【${p.abilities.map((a) => a.nameJa).join('・')}】` : ''}`,
              )
              .join(' / ')}
          </p>
          <div className="gp-advice">
            <strong>{t('gameplan.advice')}</strong>
            {advice.length === 0 ? (
              <span> {t('gameplan.noAdvice')}</span>
            ) : (
              <ol>
                {advice.map((a) => (
                  <li key={a.id}>{adviceText(a, [...data.players, ...(opp?.players ?? [])])}</li>
                ))}
              </ol>
            )}
            <button
              type="button"
              className="icon-button"
              disabled={advice.length === 0}
              onClick={() => {
                setMessage(t('gameplan.applied'));
                setPlan((p) => advice.reduce(applyAdvice, p));
              }}
            >
              <Icon name="check" size={18} /> {t('gameplan.applyAdvice')}
            </button>
          </div>
        </div>
      ) : (
        <p className="help">{t('gameplan.noOpponent')}</p>
      )}
      {/* The one main step (T10-09): saving for the next opponent (the standing plan without one). */}
      <div className="toolbar main-actions">
        {opp && (
          <button
            type="button"
            className="primary main-action"
            disabled={busy || (!dirty && forOpponent)}
            onClick={() => save(true)}
          >
            <Icon name="save" size={20} /> {t('gameplan.saveOpponent', { name: opp.club.abbr })}
          </button>
        )}
        <button type="button" className={opp ? 'icon-button' : 'primary main-action'} disabled={busy || !dirty} onClick={() => save(false)}>
          <Icon name="save" size={opp ? 18 : 20} /> {t('gameplan.saveStanding')}
        </button>
        <button type="button" className="icon-button" disabled={busy || !dirty} onClick={() => setPlan(saved)}>
          <Icon name="undo" size={18} /> {t('gameplan.revert')}
        </button>
        {dirty && <span className="help">{t('gameplan.dirty')}</span>}
        {forOpponent && opp && (
          <span className="help">{t('gameplan.usingOpponent', { name: opp.club.abbr })}</span>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      <PlanFields
        plan={plan}
        onChange={(f) => {
          setMessage(null);
          setPlan(f);
        }}
        players={data.players}
        oppPlayers={opp?.players ?? []}
        rotation
      />
      <div className="gp-preview" aria-label={t('gameplan.preview')}>
        <h3>{t('gameplan.preview')}</h3>
        <p>
          {t('gameplan.previewOffense', {
            run: Math.round(preview.offense.runPct),
            families: familyLine(preview.offense),
          })}
        </p>
        <p>
          {t('gameplan.previewDefense', {
            coverages: coverageLine(preview.defense, names, 4),
            blitz: Math.round(preview.defense.blitzPct),
          })}
        </p>
        <p className="help">{t('gameplan.previewNote')}</p>
      </div>
    </section>
  );
}
