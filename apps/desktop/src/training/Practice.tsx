/**
 * The practice plan (docs/06 §4.8, T4-04): the team's intensity, focus and unit drills, each
 * player's menu with the week's expected experience and injury risk, and 「コーチに任せる」.
 * The learning-point drills come with Phase 5.
 * @see docs/06_ui_ux.md §4.8, docs/02_gdd.md §9.6
 */
import { useState } from 'react';
import { DRILLS, FOCUSES, INTENSITIES, MENUS, POSITIONS, type Drill, type Menu } from '@etoile/content';
import type { PracticePlan } from '@etoile/core';
import type { PracticeData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';

type Edit = { readonly menu: Menu | null; readonly target?: string };

/** Injury risk band from the factor. */
export const riskOf = (f: number): 'LOW' | 'MID' | 'HIGH' => (f >= 1.4 ? 'HIGH' : f > 1 ? 'MID' : 'LOW');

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
  const set = (p: Partial<PracticePlan>) => {
    setPlan({ ...plan, ...p, auto: false });
    setSaved(false);
  };
  const toggleDrill = (d: Drill) =>
    set({
      drills: plan.drills.includes(d)
        ? plan.drills.filter((x) => x !== d)
        : [...plan.drills, d].slice(-data.maxDrills),
    });
  const edit = (id: number, e: Edit) => {
    setEdits(new Map(edits).set(id, e));
    setSaved(false);
  };
  return (
    <section className="practice" aria-label={t('practice.heading')}>
      <h2>{t('practice.heading')}</h2>
      <label>
        <input
          type="checkbox"
          checked={plan.auto}
          onChange={(e) => {
            setPlan({ ...plan, auto: e.target.checked });
            setSaved(false);
          }}
        />{' '}
        {t('practice.auto')}
      </label>
      <div className="gp-columns">
        <label>
          {t('practice.intensity')}{' '}
          <select value={plan.intensity} onChange={(e) => set({ intensity: e.target.value as PracticePlan['intensity'] })}>
            {INTENSITIES.map((x) => (
              <option key={x} value={x}>
                {tk(`practice.intensity.${x}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('practice.focus')}{' '}
          <select value={plan.focus} onChange={(e) => set({ focus: e.target.value as PracticePlan['focus'] })}>
            {FOCUSES.map((x) => (
              <option key={x} value={x}>
                {tk(`practice.focus.${x}`)}
              </option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend>{t('practice.drills', { n: data.maxDrills })}</legend>
          {DRILLS.map((d) => (
            <label key={d}>
              <input type="checkbox" checked={plan.drills.includes(d)} onChange={() => toggleDrill(d)} />{' '}
              {tk(`practice.drill.${d}`)}
            </label>
          ))}
        </fieldset>
      </div>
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
    </section>
  );
}
