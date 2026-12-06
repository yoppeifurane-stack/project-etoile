/**
 * The practice plan (docs/06 §4.8, T4-04, T12-04): the week's focus unit as big buttons (what
 * rises and how much, fatigue, injury risk, the practice level and the unit's faces), the
 * intensity and 「コーチに任せる」; each player's menu folded under 「細かい設定」.
 * @see docs/06_ui_ux.md §4.8, docs/02_gdd.md §9.6
 */
import { useState } from 'react';
import { INTENSITIES, MENUS, POSITIONS, type FocusUnit, type Menu } from '@etoile/content';
import type { PracticePlan } from '@etoile/core';
import type { PracticeData, PracticeUnitView } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { PlayerPicture } from '../players/Portrait.tsx';

type Edit = { readonly menu: Menu | null; readonly target?: string };

/** Injury risk band from the factor. */
export const riskOf = (f: number): 'LOW' | 'MID' | 'HIGH' => (f >= 1.4 ? 'HIGH' : f > 1 ? 'MID' : 'LOW');

/** A signed number for the buttons (+0 for zero). */
const signed = (n: number) => `${n < 0 ? '−' : '+'}${Math.abs(n)}`;

/** One focus unit's big button. */
function UnitButton({
  u,
  plan,
  chosen,
  club,
  onPick,
}: {
  u: PracticeUnitView;
  plan: PracticePlan;
  chosen: boolean;
  club: PracticeData['club'];
  onPick: (unit: FocusUnit) => void;
}) {
  const x = u.byIntensity[plan.intensity];
  const rest = u.unit === 'REST';
  const fill = u.next === undefined ? 1 : u.points / u.next;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={chosen}
      data-se="decide"
      className={`unit-button unit-${u.unit}${chosen ? ' chosen' : ''}`}
      aria-label={t('practice.unitLabel', {
        unit: tk(`practice.unit.${u.unit}`),
        level: u.level,
        exp: x.unit,
        fatigue: signed(x.fatigue),
        risk: tk(`practice.risk.${riskOf(x.injury)}`),
      })}
      onClick={() => onPick(u.unit)}
    >
      <span className="unit-head">
        <span className="unit-name">{tk(`practice.unit.${u.unit}`)}</span>
        {!rest && (
          <span className="unit-level" title={t('practice.levelOf', { n: u.level })}>
            <b>Lv{u.level}</b>
            <span className="unit-level-bar" aria-hidden="true">
              <span style={{ width: `${Math.round(Math.min(1, fill) * 100)}%` }} />
            </span>
          </span>
        )}
      </span>
      <span className="unit-faces" aria-hidden="true">
        {u.faces.map((f) => (
          <PlayerPicture key={f.playerId} p={f} slot="ICON" club={club} size={30} />
        ))}
        {rest && <span className="unit-rest-mark">{t('practice.restMark')}</span>}
      </span>
      <span className="unit-attrs">
        {rest ? t('practice.restWhat') : u.attrs.slice(0, 3).map((a) => tk(`attr.${a}`)).join('・')}
      </span>
      <span className="unit-stats">
        <span className="unit-exp">
          {rest ? t('practice.noExp') : t('practice.expShort', { n: x.unit, others: x.others })}
        </span>
        <span className="unit-meta">
          {t('practice.fatigueShort', { n: signed(x.fatigue) })}・{t('practice.riskShort', { risk: tk(`practice.risk.${riskOf(x.injury)}`) })}
        </span>
      </span>
    </button>
  );
}

export function Practice({
  data,
  onSave,
}: {
  data: PracticeData;
  onSave: (plan: PracticePlan, menus: { id: number; menu: Menu | null; target?: string }[]) => Promise<PracticeData>;
}) {
  const [plan, setPlan] = useState<PracticePlan>(data.plan);
  const [edits, setEdits] = useState<ReadonlyMap<number, Edit>>(new Map());
  const [saved, setSaved] = useState(false);
  // The plan's choices are kept at once (a tap on a big button decides the week).
  const choose = async (next: PracticePlan) => {
    setPlan(next);
    setSaved(false);
    const d = await onSave(next, []);
    if (d.plan.auto) setPlan(d.plan);
  };
  const edit = (id: number, e: Edit) => {
    setEdits(new Map(edits).set(id, e));
    setSaved(false);
  };
  return (
    <section className="practice" aria-label={t('practice.heading')}>
      <h2>{t('practice.heading')}</h2>
      <div className="practice-bar">
        <div className="practice-intensity" role="radiogroup" aria-label={t('practice.intensity')}>
          {INTENSITIES.map((x) => (
            <button
              key={x}
              type="button"
              role="radio"
              aria-checked={plan.intensity === x}
              className={plan.intensity === x ? 'chosen' : ''}
              title={tk(`practice.intensity.${x}`)}
              onClick={() => void choose({ ...plan, intensity: x, auto: false })}
            >
              {tk(`practice.intensityShort.${x}`)}
            </button>
          ))}
        </div>
        <label className="practice-auto">
          <input
            type="checkbox"
            checked={plan.auto}
            onChange={(e) => void choose({ ...plan, auto: e.target.checked })}
          />{' '}
          {t('practice.autoShort')}
        </label>
        <span className="practice-team-fatigue">{t('practice.teamFatigue', { n: data.teamFatigue })}</span>
      </div>
      <div className="unit-grid" role="radiogroup" aria-label={t('practice.units')}>
        {data.units.map((u) => (
          <UnitButton
            key={u.unit}
            u={u}
            plan={plan}
            chosen={plan.unit === u.unit}
            club={data.club}
            onPick={(unit) => void choose({ ...plan, unit, auto: false })}
          />
        ))}
      </div>
      <details className="practice-detail">
        <summary>{t('practice.detail')}</summary>
      <p className="help">{t('practice.help')}</p>
      <table className="roster">
        <thead>
          <tr>
            <th>{t('practice.col.name')}</th>
            <th>{t('practice.col.pos')}</th>
            <th>OVR</th>
            <th>{t('practice.col.condition')}</th>
            <th>{t('practice.col.fatigue')}</th>
            <th>{t('practice.col.menu')}</th>
            <th>{t('practice.col.expected')}</th>
            <th>{t('practice.col.risk')}</th>
          </tr>
        </thead>
        <tbody>
          {data.players.map((p) => {
            const e = edits.get(p.id);
            const menu = e ? (e.menu ?? 'AUTO') : p.auto ? 'AUTO' : p.menu;
            const target = e ? e.target : p.target;
            return (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td>{p.position}</td>
                <td>{p.ovr}</td>
                <td>{tk(`condition.${p.condition}`)}</td>
                <td>{Math.round(p.fatigue)}</td>
                <td>
                  <select
                    aria-label={t('practice.menuOf', { name: p.name })}
                    value={menu}
                    onChange={(ev) => {
                      const m = ev.target.value as Menu;
                      if (m === 'AUTO') edit(p.id, { menu: null });
                      else if (m === 'CONVERT') edit(p.id, { menu: m, target: POSITIONS.find((x) => x !== p.position)! });
                      else if (m === 'OVERCOME') edit(p.id, { menu: m, target: p.reds[0]!.id });
                      else edit(p.id, { menu: m });
                    }}
                  >
                    {MENUS.filter((m) => m !== 'OVERCOME' || p.reds.length > 0).map((m) => (
                      <option key={m} value={m}>
                        {m === 'AUTO' && p.auto
                          ? t('practice.menu.AUTO_IS', { menu: tk(`practice.menu.${p.menu}`) })
                          : tk(`practice.menu.${m}`)}
                      </option>
                    ))}
                  </select>
                  {menu === 'CONVERT' && (
                    <select
                      aria-label={t('practice.convertTo')}
                      value={target}
                      onChange={(ev) => edit(p.id, { menu: 'CONVERT', target: ev.target.value })}
                    >
                      {POSITIONS.filter((x) => x !== p.position).map((x) => (
                        <option key={x} value={x}>
                          {x}
                        </option>
                      ))}
                    </select>
                  )}
                  {menu === 'OVERCOME' && (
                    <select
                      aria-label={t('practice.overcomeWhat')}
                      value={target}
                      onChange={(ev) => edit(p.id, { menu: 'OVERCOME', target: ev.target.value })}
                    >
                      {p.reds.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.nameJa}
                        </option>
                      ))}
                    </select>
                  )}
                </td>
                <td>{e ? '—' : p.expected}</td>
                <td>{tk(`practice.risk.${riskOf(p.injury)}`)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>
        <button
          type="button"
          onClick={async () => {
            await onSave(
              plan,
              [...edits].map(([id, e]) => ({ id, menu: e.menu, ...(e.target ? { target: e.target } : {}) })),
            );
            setEdits(new Map());
            setSaved(true);
          }}
        >
          {t('practice.save')}
        </button>{' '}
        {saved && <span role="status">{t('practice.saved')}</span>}
      </p>
      </details>
    </section>
  );
}
