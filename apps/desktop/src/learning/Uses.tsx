/**
 * Using learning points (docs/02 §10.6, T5-08): each use with its cost, the game week's uses
 * left by type, the wallet, and the target to choose (a player and skill group, a unit, a side,
 * three prospects, a facility, a coach and rating, a coach's ability and a player, a red ability).
 * @see docs/02_gdd.md §10.5–10.6, docs/06_ui_ux.md §4.15
 */
import { useEffect, useState } from 'react';
import type { Wallet } from '@etoile/learning';
import type { LearningUsesData, SpendAction } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import type { UsesApi } from './uses.ts';

const tk = (k: string) => t(k as MessageKey);
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** The uses in the order of docs/02 §10.6 (coach teaching and overcoming T5-09). */
export const USE_ORDER: readonly SpendAction[] = ['SPECIAL_TRAINING', 'COACH_TEACHING', 'OVERCOME', 'CHEMISTRY', 'FAMILIARITY', 'SCOUT_FOCUS', 'RUSH_BUILD', 'STAFF_TRAINING', 'FAN_EVENT'];

export function Uses({ api, wallet, onSpent }: { api: UsesApi; wallet: () => Promise<Wallet>; onSpent?: () => void }) {
  const [data, setData] = useState<LearningUsesData | null>(null);
  const [w, setW] = useState<Wallet | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setData(await api.load());
    setW(await wallet());
  };
  useEffect(() => {
    load().catch((e: unknown) => setMessage(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);
  if (!data || !w) return <p>{message ?? t('app.loading')}</p>;
  const use = async (action: SpendAction, target: Record<string, unknown>) => {
    setBusy(true);
    try {
      const r = await api.spend(action, target);
      setMessage(r === 'OK' ? t('uses.done', { name: tk(`uses.${action}.name`) }) : tk(`uses.refused.${r}`));
      await load();
      onSpent?.();
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="learn-uses">
      <p>{t('learn.wallet', { it: fmt(w.IT), td: fmt(w.TD), mp: fmt(w.MP), etoile: fmt(w.ETOILE) })}</p>
      <p>{t('uses.weekly', { it: data.weekly.IT - data.used.IT, td: data.weekly.TD - data.used.TD, mp: data.weekly.MP - data.used.MP })}</p>
      {message && <p role="status">{message}</p>}
      {data.programs.map((p, i) => (
        <p key={i} className="note">
          {t('uses.program', { player: p.player, ability: p.ability, staff: p.staff, weeks: p.weeksLeft, pct: Math.round(p.chance * 100) })}
        </p>
      ))}
      {USE_ORDER.filter((a) => data.actions[a]).map((a) => {
        const def = data.actions[a]!;
        const blocked = data.used[def.type] >= data.weekly[def.type] ? t('uses.weekDone') : w[def.type] < def.cost ? t('uses.short') : null;
        return <UseRow key={a} action={a} cost={def.cost} type={def.type} data={data} blocked={blocked} busy={busy} onUse={(target) => void use(a, target)} />;
      })}
    </div>
  );
}

function UseRow({
  action,
  cost,
  type,
  data,
  blocked,
  busy,
  onUse,
}: {
  action: SpendAction;
  cost: number;
  type: 'IT' | 'TD' | 'MP';
  data: LearningUsesData;
  blocked: string | null;
  busy: boolean;
  onUse: (target: Record<string, unknown>) => void;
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
  const [red, setRed] = useState<number>(0);
  const [knack, setKnack] = useState<string>('');
  const nameOf = (id: number) => data.players.find((p) => p.id === id);
  const label = tk(`uses.${action}.name`);
  let picker: React.ReactNode = null;
  let target: Record<string, unknown> | null = {};
  switch (action) {
    case 'SPECIAL_TRAINING':
      picker = (
        <>
          <select aria-label={t('uses.player')} value={player} onChange={(e) => setPlayer(Number(e.target.value))}>
            {data.players.map((p) => (
              <option key={p.id} value={p.id}>
                {p.position} {p.name}
              </option>
            ))}
          </select>
          <select aria-label={t('uses.menu')} value={menu} onChange={(e) => setMenu(e.target.value)}>
            {data.menus.map((m) => (
              <option key={m} value={m}>
                {tk(`practice.menu.${m}`)}
              </option>
            ))}
          </select>
          {(nameOf(player)?.knacks?.length ?? 0) > 0 && (
            <select aria-label={t('uses.knack')} value={knack} onChange={(e) => setKnack(e.target.value)}>
              <option value="">{t('uses.knackNone')}</option>
              {nameOf(player)!.knacks!.map((k) => (
                <option key={k.id} value={k.id}>
                  {t('uses.knackTeach', { name: k.name })}
                </option>
              ))}
            </select>
          )}
        </>
      );
      target = player ? { playerId: player, menu, ...(knack && nameOf(player)?.knacks?.some((k) => k.id === knack) ? { knack } : {}) } : null;
      break;
    case 'CHEMISTRY':
      picker = (
        <select aria-label={t('uses.unit')} value={kind} onChange={(e) => setKind(e.target.value)}>
          {data.chemistry.map((c) => (
            <option key={c.kind} value={c.kind}>
              {t('uses.unitValue', { unit: tk(`uses.chem.${c.kind}`), v: fmt(c.value) })}
            </option>
          ))}
        </select>
      );
      target = kind ? { kind } : null;
      break;
    case 'FAMILIARITY':
      picker = (
        <select aria-label={t('uses.side')} value={side} onChange={(e) => setSide(e.target.value as 'OFF' | 'DEF')}>
          {(['OFF', 'DEF'] as const).map((s) => (
            <option key={s} value={s}>
              {t('uses.sideValue', { side: tk(`uses.side.${s}`), v: fmt(data.familiarity[s]) })}
            </option>
          ))}
        </select>
      );
      target = { side };
      break;
    case 'SCOUT_FOCUS':
      picker =
        data.prospects.length === 0 ? (
          <span className="note">{t('uses.noProspects')}</span>
        ) : (
          <select
            aria-label={t('uses.prospects')}
            multiple
            size={5}
            value={picked.map(String)}
            onChange={(e) => setPicked([...e.target.selectedOptions].map((o) => Number(o.value)).slice(0, 3))}
          >
            {data.prospects.map((p) => (
              <option key={p.id} value={p.id}>
                {t('uses.prospect', { pos: p.position, name: p.name, level: p.level })}
              </option>
            ))}
          </select>
        );
      target = picked.length > 0 ? { playerIds: picked } : null;
      break;
    case 'RUSH_BUILD':
      picker =
        data.building.filter((b) => b.weeksLeft > 1).length === 0 ? (
          <span className="note">{t('uses.noBuilding')}</span>
        ) : (
          <select aria-label={t('uses.facility')} value={facility} onChange={(e) => setFacility(e.target.value)}>
            {data.building
              .filter((b) => b.weeksLeft > 1)
              .map((b) => (
                <option key={b.kind} value={b.kind}>
                  {t('uses.building', { kind: tk(`finance.facility.${b.kind}`), weeks: b.weeksLeft })}
                </option>
              ))}
          </select>
        );
      target = facility ? { kind: facility } : null;
      break;
    case 'STAFF_TRAINING':
      picker =
        open.length === 0 ? (
          <span className="note">{t('uses.noStaff')}</span>
        ) : (
          <>
            <select aria-label={t('uses.staff')} value={staff} onChange={(e) => setStaff(Number(e.target.value))}>
              {open.map((s) => (
                <option key={s.id} value={s.id}>
                  {tk(`staff.role.${s.role}`)} {s.name}
                </option>
              ))}
            </select>
            <select aria-label={t('uses.rating')} value={rating} onChange={(e) => setRating(e.target.value)}>
              <option value="">—</option>
              {ratings.map((r) => (
                <option key={r} value={r}>
                  {tk(`uses.rating.${r}`)}
                </option>
              ))}
            </select>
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
            <select aria-label={t('uses.teach')} value={teach} onChange={(e) => setTeach(Number(e.target.value))}>
              {data.teaching.map((o, i) => (
                <option key={`${o.staffId}-${o.abilityId}`} value={i}>
                  {t('uses.teachOption', { staff: o.staff, ability: o.ability, rarity: tk(`rarity.${o.rarity}`) })}
                </option>
              ))}
            </select>
            <select aria-label={t('uses.player')} value={pupil.id} onChange={(e) => setLearner(Number(e.target.value))}>
              {lesson.players.map((p) => (
                <option key={p.id} value={p.id}>
                  {t('uses.teachPlayer', { pos: nameOf(p.id)?.position ?? '', name: nameOf(p.id)?.name ?? String(p.id), pct: Math.round(p.chance * 100) })}
                </option>
              ))}
            </select>
          </>
        );
      target = lesson && pupil ? { staffId: lesson.staffId, abilityId: lesson.abilityId, playerId: pupil.id } : null;
      break;
    case 'OVERCOME':
      picker =
        data.red.length === 0 ? (
          <span className="note">{t('uses.noRed')}</span>
        ) : (
          <select aria-label={t('uses.red')} value={red} onChange={(e) => setRed(Number(e.target.value))}>
            {data.red.map((r, i) => (
              <option key={`${r.playerId}-${r.abilityId}`} value={i}>
                {t('uses.redOption', { player: r.player, ability: r.ability })}
              </option>
            ))}
          </select>
        );
      target = data.red[red] ? { playerId: data.red[red].playerId, abilityId: data.red[red].abilityId } : null;
      break;
    case 'FAN_EVENT':
      picker = <span>{t('uses.popularity', { n: data.popularity })}</span>;
      break;
    default:
      target = null;
  }
  return (
    <div className="use-row">
      <h4>
        {label} <small>（{type} {cost}）</small>
      </h4>
      <p className="note">{tk(`uses.${action}.effect`)}</p>
      <div className="use-picker">
        {picker}
        <button type="button" disabled={busy || blocked !== null || target === null} onClick={() => target && onUse(target)}>
          {blocked ?? t('uses.use', { cost, type })}
        </button>
      </div>
    </div>
  );
}
