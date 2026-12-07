/**
 * Using learning points (docs/02 §10.6, T5-08; rebuilt in T10-07, ADR-015): the wallet large (one
 * kind of points and no weekly limit since T12-19, ADR-019), a big card for each use (icon, cost, effect in a line; dimmed
 * with the reason when it cannot be used), and a sheet with the target, a preview and the button.
 * The special training shows the skills' experience with what this use adds lit up, 「あと○回で UP」
 * and 「使うと +1」; a use drops the wallet, grows the gauges and, since T12-05, raises the skills on the
 * spot: the stamp shows 「UP!」 with each attribute old→new and its rank, with a sound. The sheet stays
 * open for 「もう1回」. The player of the special training, coach teaching and overcoming is picked
 * on her card (T12-19, `PlayerPick`).
 * @see docs/02_gdd.md §10.5–10.6, docs/06_ui_ux.md §4.15
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Wallet } from '@etoile/learning';
import type { GrowthUp, LearningUsesData, SpendAction, TrainingSkill } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import type { UsesApi } from './uses.ts';
import { Icon, type IconName } from '../ui/icons/index.ts';
import { RankBadge, UpBurst } from '../ui/status.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { Button, Picker, Segmented } from '../ui/controls.tsx';
import { director } from '../scene/director.ts';
import { PlayerPick } from './PlayerPick.tsx';

const tk = (k: string, v?: Readonly<Record<string, string | number>>) => t(k as MessageKey, v);
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** The uses in the order of docs/02 §10.6 (coach teaching and overcoming T5-09). */
export const USE_ORDER: readonly SpendAction[] = ['SPECIAL_TRAINING', 'COACH_TEACHING', 'OVERCOME', 'CHEMISTRY', 'FAMILIARITY', 'SCOUT_FOCUS', 'RUSH_BUILD', 'STAFF_TRAINING', 'FAN_EVENT'];

/** The learning points' icon (one kind since T12-19). */
export const POINT_ICON: IconName = 'coin';
const ACTION_ICON: Readonly<Record<SpendAction, IconName>> = {
  SPECIAL_TRAINING: 'up',
  COACH_TEACHING: 'book',
  OVERCOME: 'shield',
  CHEMISTRY: 'link',
  FAMILIARITY: 'zone',
  SCOUT_FOCUS: 'eye',
  RUSH_BUILD: 'cube',
  STAFF_TRAINING: 'whistle',
  FAN_EVENT: 'heart',
};
/** The practice menus' icons (the special training's skill groups). */
export const MENU_ICON: Readonly<Record<string, IconName>> = {
  ACCURACY: 'target',
  ROUTE: 'route',
  CATCH: 'ball',
  BLOCK: 'shield',
  TACKLE: 'tackle',
  SPEED: 'speed',
  STRENGTH: 'power',
  READ: 'idea',
};

/** The points the experience buys (at most the costs given). */
export function pointsFor(exp: number, costs: readonly number[]): number {
  let e = exp;
  let k = 0;
  while (k < costs.length && e >= costs[k]!) e -= costs[k++]!;
  return k;
}

/**
 * A skill after `add` more experience: the points it will gain next week, the uses still needed for
 * the next point (0 when one is coming), and the gauge toward the next point now and after.
 * The week's own practice is not counted (it only brings the point sooner). @see docs/02 §6.2, §10.6
 */
export function trainingPreview(s: TrainingSkill, add: number): { points: number; uses: number; fill: number; after: number } {
  const points = pointsFor(s.exp + add, s.costs);
  const now = pointsFor(s.exp, s.costs);
  const spent = s.costs.slice(0, now).reduce((a, b) => a + b, 0);
  const next = s.costs[Math.min(now, s.costs.length - 1)] ?? 1;
  const left = s.exp - spent;
  const fill = Math.min(1, left / next);
  const after = Math.min(1, (left + add) / next);
  const uses = points > now ? 0 : add > 0 ? Math.ceil((next - left) / add) : Infinity;
  return { points, uses, fill, after };
}

/** Why a use cannot be bought now (the points, no target), or null. No weekly limit since T12-19. */
export function blockedReason(a: SpendAction, data: LearningUsesData, w: Wallet): string | null {
  const def = data.actions[a];
  if (!def) return t('uses.refused.UNKNOWN_ACTION');
  if (w.PT < def.cost) return t('uses.short');
  const none =
    (a === 'SPECIAL_TRAINING' && data.players.length === 0) ||
    (a === 'SCOUT_FOCUS' && data.prospects.length === 0) ||
    (a === 'RUSH_BUILD' && !data.building.some((b) => b.weeksLeft > 1)) ||
    (a === 'STAFF_TRAINING' && !data.staff.some((s) => !s.trained)) ||
    (a === 'COACH_TEACHING' && data.teaching.length === 0) ||
    (a === 'OVERCOME' && data.red.length === 0) ||
    // T12-19: no weekly limit, so a use whose target is full (100) is not offered.
    (a === 'CHEMISTRY' && !data.chemistry.some((c) => c.value < 100)) ||
    (a === 'FAMILIARITY' && data.familiarity.OFF >= 100 && data.familiarity.DEF >= 100) ||
    (a === 'FAN_EVENT' && data.popularity >= 100);
  return none ? t('uses.noTarget') : null;
}

/** A sound of the points screen (silent until the assets exist, docs/12). */
export type PointsCue = (key: 'points.spend' | 'points.up') => void;
const directorCue: PointsCue = (key) => director.cue(key, {});

function WalletTile({ amount, drop }: { amount: number; drop: { n: number; key: number } | null }) {
  return (
    <div className="wallet wallet-PT" aria-label={t('uses.walletLabel', { n: fmt(amount) })}>
      <Icon name={POINT_ICON} size={26} />
      <span className="wallet-type" aria-hidden="true">
        {t('uses.wallet')}
      </span>
      <span className="wallet-amount" key={drop?.key ?? 0} aria-hidden="true">
        {fmt(amount)}
      </span>
      {drop && (
        <span className="wallet-drop" key={`d${drop.key}`} aria-hidden="true">
          {t('uses.spent', { n: fmt(drop.n) })}
        </span>
      )}
    </div>
  );
}

/** The points screen: the wallet, the uses and the sheet of one. @see docs/02_gdd.md §10.6 */
export function Uses({ api, wallet, onSpent, cue = directorCue }: { api: UsesApi; wallet: () => Promise<Wallet>; onSpent?: () => void; cue?: PointsCue }) {
  const [data, setData] = useState<LearningUsesData | null>(null);
  const [w, setW] = useState<Wallet | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<SpendAction | null>(null);
  const [drop, setDrop] = useState<{ n: number; key: number } | null>(null);
  const [stamp, setStamp] = useState<{ key: number; growth: GrowthUp } | null>(null);
  const [usedHere, setUsedHere] = useState(0);
  const load = async () => {
    const d = await api.load();
    setData(d);
    setW(await wallet());
    return d;
  };
  useEffect(() => {
    load().catch((e: unknown) => setMessage(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);
  if (!data || !w) return <p>{message ?? t('app.loading')}</p>;
  const use = async (action: SpendAction, target: Record<string, unknown>) => {
    setBusy(true);
    try {
      let grown: GrowthUp | undefined;
      const r = await api.spend(action, target, (g) => (grown = g));
      if (r === 'OK') {
        const def = data.actions[action]!;
        setMessage(t('uses.done', { name: tk(`uses.${action}.name`) }));
        setDrop({ n: def.cost, key: Date.now() });
        setUsedHere((n) => n + 1);
        cue('points.spend');
        await load();
        // the special training rose on the spot (T12-05): the stamp with old→new and its sound
        const g = grown as GrowthUp | undefined;
        if (action === 'SPECIAL_TRAINING' && g && g.ups.length > 0) {
          setStamp({ key: Date.now(), growth: g });
          cue('points.up');
        }
      } else {
        setMessage(tk(`uses.refused.${r}`));
        await load();
      }
      onSpent?.();
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="learn-uses">
      <div className="wallets">
        <WalletTile amount={w.PT} drop={drop} />
      </div>
      <p className="use-etoile help">
        <Icon name="star" size={14} /> {t('uses.etoile', { n: fmt(w.ETOILE) })}
      </p>
      {message && !open && <p role="status">{message}</p>}
      {data.programs.map((p, i) => (
        <p key={i} className="note">
          {t('uses.program', { player: p.player, ability: p.ability, staff: p.staff, weeks: p.weeksLeft, pct: Math.round(p.chance * 100) })}
        </p>
      ))}
      <ul className="use-cards">
        {USE_ORDER.filter((a) => data.actions[a]).map((a) => {
          const def = data.actions[a]!;
          const reason = blockedReason(a, data, w);
          return (
            <li key={a}>
              <button
                type="button"
                className="use-card"
                disabled={reason !== null}
                onClick={() => {
                  setOpen(a);
                  setMessage(null);
                  setStamp(null);
                  setUsedHere(0);
                }}
              >
                <Icon name={ACTION_ICON[a]} size={28} />
                <span className="use-card-name">{tk(`uses.${a}.name`)}</span>
                <span className="use-card-cost">
                  <Icon name={POINT_ICON} size={14} /> {t('uses.cost', { cost: def.cost })}
                </span>
                <span className="use-card-effect">{tk(`uses.${a}.short`)}</span>
                {reason && <span className="use-card-reason">{reason}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {open && data.actions[open] && (
        <UseRow
          action={open}
          cost={data.actions[open]!.cost}
          gain={data.actions[open]!.gain}
          data={data}
          blocked={blockedReason(open, data, w)}
          busy={busy}
          again={usedHere > 0}
          onUse={(target) => void use(open, target)}
          onClose={() => setOpen(null)}
          wallet={<WalletTile amount={w.PT} drop={drop} />}
          message={message}
          stamp={stamp}
        />
      )}
    </div>
  );
}

/** A unit's chemistry or a side's familiarity (0–100) with what the use adds lit up. */
function GainBar({ label, value, gain }: { label: string; value: number; gain: number }) {
  const add = Math.max(0, Math.min(100 - value, gain));
  return (
    <div className="use-gain">
      <span className="use-gain-label">{label}</span>
      <span className="exp-bar" aria-hidden="true">
        <span className="exp-fill" style={{ width: `${value}%` }} />
        {add > 0 && <span className="exp-adding" style={{ left: `${value}%`, width: `${add}%` }} />}
      </span>
      <span className="use-gain-value">
        {fmt(value)}
        {add > 0 && <span className="delta delta-up"> {t('status.up', { n: fmt(add) })}</span>}
      </span>
    </div>
  );
}

/** The special training's skills: rank, value, the experience gauge with this use lit up, and what comes of it. */
function TrainingRows({ skills, add, menu }: { skills: readonly (readonly [string, TrainingSkill])[]; add: number; menu: string }) {
  return (
    <ul className="exp-rows">
      {skills.map(([a, s]) => {
        const p = trainingPreview(s, add);
        return (
          <li key={a} className={`exp-row rank-${s.rank}`}>
            <Icon name={MENU_ICON[menu] ?? 'star'} size={18} />
            <span className="exp-name">{tk(`attr.${a}`)}</span>
            <RankBadge rank={s.rank} size="lg" />
            <span className="exp-value">{s.value}</span>
            <span className="exp-bar" aria-hidden="true">
              <span className="exp-fill" style={{ width: `${p.fill * 100}%` }} />
              <span className="exp-adding" style={{ left: `${p.fill * 100}%`, width: `${Math.max(0, p.after - p.fill) * 100}%` }} />
            </span>
            <span className={`exp-note${p.points > 0 ? ' coming' : ''}`}>{p.points > 0 ? t('uses.upNow', { n: p.points }) : t('uses.toUp', { n: p.uses })}</span>
          </li>
        );
      })}
    </ul>
  );
}

function UseRow({
  action,
  cost,
  gain,
  data,
  blocked,
  busy,
  again,
  onUse,
  onClose,
  wallet,
  message,
  stamp,
}: {
  action: SpendAction;
  cost: number;
  gain: number | undefined;
  data: LearningUsesData;
  blocked: string | null;
  busy: boolean;
  /** Used here already: the button says 「もう1回」. */
  again: boolean;
  onUse: (target: Record<string, unknown>, before?: TrainingSkill[]) => void;
  onClose: () => void;
  /** The use's wallet, small, on top of the sheet. */
  wallet: ReactNode;
  message: string | null;
  /** What the last use raised on the spot (the stamp), or null. */
  stamp: { key: number; growth: GrowthUp } | null;
}) {
  const [player, setPlayer] = useState<number>(data.players[0]?.id ?? 0);
  const [menu, setMenu] = useState<string>(data.menus[0] ?? '');
  const [kind, setKind] = useState<string>(data.chemistry[0]?.kind ?? '');
  const [side, setSide] = useState<'OFF' | 'DEF'>('OFF');
  const [picked, setPicked] = useState<readonly number[]>([]);
  const [facility, setFacility] = useState<string>(data.building.find((b) => b.weeksLeft > 1)?.kind ?? '');
  const open = data.staff.filter((s) => !s.trained);
  const [staff, setStaff] = useState<number>(open[0]?.id ?? 0);
  const ratings = Object.keys(data.staff.find((s) => s.id === staff)?.ratings ?? {});
  const [rating, setRating] = useState<string>('');
  const [teach, setTeach] = useState<number>(0);
  const lesson = data.teaching[teach];
  const [learner, setLearner] = useState<number>(0);
  const pupil = lesson?.players.find((p) => p.id === learner) ?? lesson?.players[0];
  // Overcoming (T12-19): her card, then which red ability when she has more than one.
  const redPlayers = data.players.filter((p) => data.red.some((r) => r.playerId === p.id));
  const [redPlayer, setRedPlayer] = useState<number>(redPlayers[0]?.id ?? 0);
  const redsOf = data.red.filter((r) => r.playerId === redPlayer);
  const [redAbility, setRedAbility] = useState<string>(redsOf[0]?.abilityId ?? '');
  const redPick = redsOf.find((r) => r.abilityId === redAbility) ?? redsOf[0];
  const [knack, setKnack] = useState<string>('');
  const nameOf = (id: number) => data.players.find((p) => p.id === id);
  /** A player's skills of a group (the special training's card and preview). */
  const skillsOf = (id: number, m: string) =>
    (data.training.menus[m] ?? []).map((a) => [a, data.training.players[id]?.[a]] as const).filter((x): x is readonly [string, TrainingSkill] => Boolean(x[1]));
  const label = tk(`uses.${action}.name`);
  let picker: ReactNode = null;
  let preview: ReactNode = null;
  let before: TrainingSkill[] | undefined;
  let target: Record<string, unknown> | null = {};
  switch (action) {
    case 'SPECIAL_TRAINING':
      picker = (
        <>
          <div className="use-menus" role="radiogroup" aria-label={t('uses.menu')}>
            {data.menus.map((m) => (
              <button key={m} type="button" role="radio" aria-checked={menu === m} className="use-chip" onClick={() => setMenu(m)}>
                <Icon name={MENU_ICON[m] ?? 'star'} size={16} /> {tk(`practice.menu.${m}`)}
              </button>
            ))}
          </div>
          <PlayerPick players={data.players} value={player} onChange={setPlayer} club={data.club} skills={(id) => skillsOf(id, menu)} />
          {(nameOf(player)?.knacks?.length ?? 0) > 0 && (
            <Picker
              label={t('uses.knack')}
              value={knack}
              options={[{ id: '', label: t('uses.knackNone') }, ...nameOf(player)!.knacks!.map((k) => ({ id: k.id, label: t('uses.knackTeach', { name: k.name }) }))]}
              onChange={setKnack}
            />
          )}
        </>
      );
      target = player ? { playerId: player, menu, ...(knack && nameOf(player)?.knacks?.some((k) => k.id === knack) ? { knack } : {}) } : null;
      {
        const skills = skillsOf(player, menu);
        before = skills.map(([, s]) => s);
        preview = skills.length > 0 && (
          <>
            <TrainingRows skills={skills} add={data.training.exp} menu={menu} />
            <p className="help">{t('uses.previewHelp')}</p>
          </>
        );
      }
      break;
    case 'CHEMISTRY':
      picker = (
        <Picker
          label={t('uses.unit')}
          value={kind}
          options={data.chemistry.map((c) => ({ id: c.kind, label: t('uses.unitValue', { unit: tk(`uses.chem.${c.kind}`), v: fmt(c.value) }) }))}
          onChange={setKind}
        />
      );
      target = kind ? { kind } : null;
      {
        const c = data.chemistry.find((x) => x.kind === kind);
        if (c) preview = <GainBar label={tk(`uses.chem.${c.kind}`)} value={c.value} gain={gain ?? 0} />;
      }
      break;
    case 'FAMILIARITY':
      picker = (
        <Segmented<'OFF' | 'DEF'>
          label={t('uses.side')}
          options={(['OFF', 'DEF'] as const).map((s) => ({ id: s, label: t('uses.sideValue', { side: tk(`uses.side.${s}`), v: fmt(data.familiarity[s]) }) }))}
          value={side}
          onChange={setSide}
        />
      );
      target = { side };
      preview = <GainBar label={tk(`uses.side.${side}`)} value={data.familiarity[side]} gain={gain ?? 0} />;
      break;
    case 'SCOUT_FOCUS':
      picker =
        data.prospects.length === 0 ? (
          <span className="note">{t('uses.noProspects')}</span>
        ) : (
          <div className="use-picks" role="group" aria-label={t('uses.prospects')}>
            <p className="help">{t('uses.picked', { n: picked.length })}</p>
            {data.prospects.map((p) => {
              const on = picked.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  className="use-chip"
                  aria-pressed={on}
                  disabled={!on && picked.length >= 3}
                  onClick={() => setPicked(on ? picked.filter((x) => x !== p.id) : [...picked, p.id])}
                >
                  {t('uses.prospect', { pos: p.position, name: p.name, level: p.level })}
                </button>
              );
            })}
          </div>
        );
      target = picked.length > 0 ? { playerIds: picked } : null;
      break;
    case 'RUSH_BUILD':
      picker =
        data.building.filter((b) => b.weeksLeft > 1).length === 0 ? (
          <span className="note">{t('uses.noBuilding')}</span>
        ) : (
          <Picker
            label={t('uses.facility')}
            value={facility}
            options={data.building.filter((b) => b.weeksLeft > 1).map((b) => ({ id: b.kind, label: t('uses.building', { kind: tk(`finance.facility.${b.kind}`), weeks: b.weeksLeft }) }))}
            onChange={setFacility}
          />
        );
      target = facility ? { kind: facility } : null;
      break;
    case 'STAFF_TRAINING':
      picker =
        open.length === 0 ? (
          <span className="note">{t('uses.noStaff')}</span>
        ) : (
          <>
            <Picker
              label={t('uses.staff')}
              value={String(staff)}
              options={open.map((s) => ({ id: String(s.id), label: `${tk(`staff.role.${s.role}`)} ${s.name}` }))}
              onChange={(id) => setStaff(Number(id))}
            />
            <Picker
              label={t('uses.rating')}
              value={rating}
              options={[{ id: '', label: '—' }, ...ratings.map((r) => ({ id: r, label: tk(`uses.rating.${r}`) }))]}
              onChange={setRating}
            />
          </>
        );
      target = staff && rating ? { staffId: staff, rating } : null;
      break;
    case 'COACH_TEACHING':
      picker =
        !lesson || !pupil ? (
          <span className="note">{t('uses.noTeaching')}</span>
        ) : (
          <>
            <Picker
              label={t('uses.teach')}
              value={String(teach)}
              options={data.teaching.map((o, i) => ({ id: String(i), label: t('uses.teachOption', { staff: o.staff, ability: o.ability, rarity: tk(`rarity.${o.rarity}`) }) }))}
              onChange={(i) => setTeach(Number(i))}
            />
            <PlayerPick
              players={lesson.players.flatMap((p) => nameOf(p.id) ?? [])}
              value={pupil.id}
              onChange={setLearner}
              club={data.club}
              chance={(id) => lesson.players.find((p) => p.id === id)?.chance}
            />
          </>
        );
      target = lesson && pupil ? { staffId: lesson.staffId, abilityId: lesson.abilityId, playerId: pupil.id } : null;
      break;
    case 'OVERCOME':
      picker =
        data.red.length === 0 ? (
          <span className="note">{t('uses.noRed')}</span>
        ) : (
          <>
            <PlayerPick
              players={redPlayers}
              value={redPlayer}
              onChange={(id) => {
                setRedPlayer(id);
                setRedAbility(data.red.find((r) => r.playerId === id)?.abilityId ?? '');
              }}
              club={data.club}
              reds={(id) => data.red.filter((r) => r.playerId === id).map((r) => r.ability)}
            />
            {redsOf.length > 1 && (
              <div className="use-menus" role="radiogroup" aria-label={t('uses.pick.whichRed')}>
                {redsOf.map((r) => (
                  <button key={r.abilityId} type="button" role="radio" aria-checked={redPick?.abilityId === r.abilityId} className="use-chip" onClick={() => setRedAbility(r.abilityId)}>
                    {r.ability}
                  </button>
                ))}
              </div>
            )}
          </>
        );
      target = redPick ? { playerId: redPick.playerId, abilityId: redPick.abilityId } : null;
      break;
    case 'FAN_EVENT':
      picker = <GainBar label={t('uses.popularity', { n: data.popularity })} value={data.popularity} gain={gain ?? 0} />;
      break;
    default:
      target = null;
  }
  return (
    <Sheet
      title={label}
      onClose={onClose}
      className="use-sheet"
      footer={
        <>
          {message && (
            <p role="status" className="use-message">
              {message}
            </p>
          )}
          <Button variant="primary" big className="use-go" disabled={busy || blocked !== null || target === null} onClick={() => target && onUse(target, before)}>
            {blocked ?? t(again ? 'uses.again' : 'uses.use', { cost })}
          </Button>
        </>
      }
    >
      <div className="use-row">
        <div className="wallets wallets-small">{wallet}</div>
        <p className="use-effect">
          <Icon name={POINT_ICON} size={16} /> <strong>{t('uses.cost', { cost })}</strong> {tk(`uses.${action}.effect`)}
        </p>
        <div className="use-picker">{picker}</div>
        {preview}
      </div>
      {stamp && (
        <div className="use-stamp" key={stamp.key} role="status">
          <UpBurst label={t('uses.upNowStamp')} />
          <ul className="use-stamp-ups">
            {stamp.growth.ups.map((u) => (
              <li key={u.key}>
                <span>{tk(`attr.${u.key}`)}</span> <span className="num">{u.from}→{u.to}</span>
                {u.toRank !== u.fromRank && <RankBadge rank={u.toRank} size="sm" />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>
  );
}
