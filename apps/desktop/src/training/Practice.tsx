/**
 * The practice plan (docs/06 §4.8, T4-04, T12-04, T12-13): the intensity switch on top; the week's
 * focus unit as six large cards (name and level, its positions, what rises and how much, fatigue,
 * injury risk in three colours, the unit's faces); 「コーチに任せる」 and 「○○で決定」 at the foot.
 * Each player's menu as row cards folded under 「細かい設定」.
 * @see docs/06_ui_ux.md §4.8, docs/02_gdd.md §9.6
 */
import { useState } from 'react';
import { INTENSITIES, MENUS, POSITIONS, type FocusUnit, type Menu } from '@etoile/content';
import type { PracticePlan } from '@etoile/core';
import type { PracticeData, PracticeRow, PracticeUnitView } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { PlayerPicture } from '../players/Portrait.tsx';
import { Button, Picker, Segmented } from '../ui/controls.tsx';
import { FaceRing, GoldMark } from '../ui/game.tsx';
import { Icon } from '../ui/icons/Icon.tsx';
import { Sheet } from '../ui/Sheet.tsx';

type Edit = { readonly menu: Menu | null; readonly target?: string };

/** Injury risk band from the factor. */
export const riskOf = (f: number): 'LOW' | 'MID' | 'HIGH' =>
  f >= 1.4 ? 'HIGH' : f > 1 ? 'MID' : 'LOW';

/** A signed number for the cards (+0 for zero). */
const signed = (n: number) => `${n < 0 ? '−' : '+'}${Math.abs(n)}`;

/** One focus unit's large card. */
function UnitCard({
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
  const risk = riskOf(x.injury);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={chosen}
      data-se="decide"
      className={`unit-button unit-card unit-${u.unit}${chosen ? ' chosen' : ''}`}
      aria-label={t('practice.unitLabel', {
        unit: tk(`practice.unit.${u.unit}`),
        level: u.level,
        exp: x.unit,
        others: x.others,
        fatigue: signed(x.fatigue),
        risk: tk(`practice.risk.${risk}`),
      })}
      onClick={() => onPick(u.unit)}
    >
      {chosen && <GoldMark className="unit-focus">{t('practice.focusMark')}</GoldMark>}
      <span className="unit-head">
        <span className="unit-name">{tk(`practice.unit.${u.unit}`)}</span>
        {!rest && (
          <span className="unit-level" title={t('practice.levelOf', { n: u.level })}>
            <b className="ds-num">Lv{u.level}</b>
            <span className="unit-level-bar" aria-hidden="true">
              <span style={{ width: `${Math.round(Math.min(1, fill) * 100)}%` }} />
            </span>
          </span>
        )}
      </span>
      <span className="unit-attrs">
        {rest ? (
          <span className="ds-chip-static">{t('practice.restWhat')}</span>
        ) : (
          u.attrs.slice(0, 2).map((a) => (
            <span key={a} className="ds-chip-static">
              {tk(`attr.${a}`)}
            </span>
          ))
        )}
      </span>
      {/* The week's experience as an integer (T19-05, docs/06 §3.3 きまり5); the others' in the label. */}
      <span className="unit-exp">
        {/* Rest: no line (its chip already says what it does; T20-03 kept the screen under §3.3's 200 characters). */}
        {rest ? null : (
          <>
            <Icon name="up" size={16} />
            <b className="ds-num">{t('practice.expMain', { n: x.unit })}</b>
          </>
        )}
      </span>
      <span className="unit-meta">
        <span className="unit-fatigue">
          <Icon name="bolt" size={14} />
          <span className="ds-num">{signed(x.fatigue)}</span>
        </span>
        <span className={`unit-risk risk-${risk}`}>
          <Icon name="shield" size={14} />
          {tk(`practice.risk.${risk}`)}
        </span>
      </span>
      <span className="unit-faces" aria-hidden="true">
        {u.faces.map((f) => (
          <FaceRing key={f.playerId} main={f.main === true} size={30}>
            <PlayerPicture p={f} slot="ICON" club={club} size={26} />
          </FaceRing>
        ))}
        {rest && (
          <span className="unit-rest-mark">
            <Icon name="moon" size={22} />
          </span>
        )}
      </span>
    </button>
  );
}

/** One player's row card under 「細かい設定」: name, position, OVR, condition and fatigue; the menu as a picker. */
function MenuRow({
  p,
  edit,
  onEdit,
}: {
  p: PracticeRow;
  edit: Edit | undefined;
  onEdit: (e: Edit) => void;
}) {
  const menu: Menu = edit ? (edit.menu ?? 'AUTO') : p.auto ? 'AUTO' : p.menu;
  const target = edit ? edit.target : p.target;
  return (
    <li className="ds-rowcard practice-row">
      <span className="ds-rowcard-main">
        <span className="practice-row-name">{p.name}</span>
        <span className="practice-row-meta">
          <span className="ds-num">{p.position}</span>
          <span>
            OVR <b className="ds-num">{p.ovr}</b>
          </span>
          <span>{tk(`condition.${p.condition}`)}</span>
          <span>{t('practice.fatigueShort', { n: Math.round(p.fatigue) })}</span>
          <span>
            {t('practice.col.expected')} {edit ? '—' : p.expected}
          </span>
          <span className={`unit-risk risk-${riskOf(p.injury)}`}>
            {t('practice.riskShort', { risk: tk(`practice.risk.${riskOf(p.injury)}`) })}
          </span>
        </span>
      </span>
      <Picker
        label={t('practice.menuOf', { name: p.name })}
        value={menu}
        options={MENUS.filter((m) => m !== 'OVERCOME' || p.reds.length > 0).map((m) => ({
          id: m,
          label:
            m === 'AUTO' && p.auto
              ? t('practice.menu.AUTO_IS', { menu: tk(`practice.menu.${p.menu}`) })
              : tk(`practice.menu.${m}`),
        }))}
        onChange={(m) => {
          if (m === 'AUTO') onEdit({ menu: null });
          else if (m === 'CONVERT')
            onEdit({ menu: m, target: POSITIONS.find((x) => x !== p.position)! });
          else if (m === 'OVERCOME') onEdit({ menu: m, target: p.reds[0]!.id });
          else onEdit({ menu: m });
        }}
      />
      {menu === 'CONVERT' && (
        <Picker
          label={t('practice.convertTo')}
          value={target ?? ''}
          options={POSITIONS.filter((x) => x !== p.position).map((x) => ({ id: x, label: x }))}
          onChange={(x) => onEdit({ menu: 'CONVERT', target: x })}
        />
      )}
      {menu === 'OVERCOME' && (
        <Picker
          label={t('practice.overcomeWhat')}
          value={target ?? ''}
          options={p.reds.map((r) => ({ id: r.id, label: r.nameJa }))}
          onChange={(x) => onEdit({ menu: 'OVERCOME', target: x })}
        />
      )}
    </li>
  );
}

/**
 * The learning's tailwind on the practice screen (T19-05, docs/02 §17.2): this week's percent (kept
 * in the save, else the one the stock would give now) and the stock of answers.
 * @see docs/02_gdd.md §17.2, docs/06 §4.8
 */
export function TailwindLine({ tw, stock }: { tw: NonNullable<PracticeData['tailwind']>; stock?: { readonly stock: number; readonly pct: number } }) {
  const pct = Math.round(tw.charged ? tw.pct : (stock?.pct ?? 0));
  return (
    <p className="practice-tailwind" data-pct={pct}>
      <Icon name="sparkle" size={18} />
      <b>{t('practice.tailwind', { n: pct })}</b>
      {stock && <span className="practice-tailwind-stock ds-num">{t('practice.tailwindStock', { n: stock.stock })}</span>}
    </p>
  );
}

export function Practice({
  data,
  stock,
  onSave,
  onDone,
}: {
  data: PracticeData;
  /** The tailwind's stock in learning.db and the week's percent it would give (T19-05); absent without learning.db. */
  stock?: { readonly stock: number; readonly pct: number };
  onSave: (
    plan: PracticePlan,
    menus: { id: number; menu: Menu | null; target?: string }[],
  ) => Promise<PracticeData>;
  /** After 「○○で決定」: back to the home. */
  onDone?: () => void;
}) {
  const [plan, setPlan] = useState<PracticePlan>(data.plan);
  const [edits, setEdits] = useState<ReadonlyMap<number, Edit>>(new Map());
  const [saved, setSaved] = useState(false);
  const [detail, setDetail] = useState(false);
  // The plan's choices are kept at once (a tap on a card decides the week).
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
    <section className="practice ds-practice" aria-label={t('practice.heading')}>
      <h2>{t('practice.heading')}</h2>
      <div className="practice-bar">
        <Segmented
          className="practice-intensity"
          label={t('practice.intensity')}
          violet
          value={plan.intensity}
          options={INTENSITIES.map((x) => ({ id: x, label: tk(`practice.intensityShort.${x}`) }))}
          onChange={(x) => void choose({ ...plan, intensity: x, auto: false })}
        />
        <span className="practice-team-fatigue">
          {t('practice.teamFatigue', { n: data.teamFatigue })}
        </span>
        <Button
          className="practice-detail-open"
          aria-label={t('practice.detail')}
          aria-expanded={detail}
          onClick={() => setDetail(true)}
        >
          <Icon name="gear" size={20} />
        </Button>
      </div>
      {data.tailwind && <TailwindLine tw={data.tailwind} {...(stock ? { stock } : {})} />}
      <div className="unit-grid" role="radiogroup" aria-label={t('practice.units')}>
        {data.units.map((u) => (
          <UnitCard
            key={u.unit}
            u={u}
            plan={plan}
            chosen={plan.unit === u.unit}
            club={data.club}
            onPick={(unit) => void choose({ ...plan, unit, auto: false })}
          />
        ))}
      </div>
      <div className="practice-foot">
        <Button
          variant="secondary"
          className="practice-auto"
          aria-pressed={plan.auto}
          onClick={() => void choose({ ...plan, auto: !plan.auto })}
        >
          {plan.auto && <Icon name="check" size={18} />}
          {t('practice.autoShort')}
        </Button>
        <Button variant="primary" chevron className="practice-decide" onClick={() => onDone?.()}>
          {t('practice.decide', { unit: tk(`practice.unit.${plan.unit}`) })}
        </Button>
      </div>
      {detail && (
        <Sheet
          title={t('practice.detail')}
          onClose={() => setDetail(false)}
          className="practice-detail"
          footer={
            <p className="practice-save">
              <Button
                variant="primary"
                onClick={async () => {
                  await onSave(
                    plan,
                    [...edits].map(([id, e]) => ({
                      id,
                      menu: e.menu,
                      ...(e.target ? { target: e.target } : {}),
                    })),
                  );
                  setEdits(new Map());
                  setSaved(true);
                }}
              >
                {t('practice.save')}
              </Button>
              {saved && <span role="status">{t('practice.saved')}</span>}
            </p>
          }
        >
          <p className="help">{t('practice.help')}</p>
          <ul className="ds-rowcards">
            {data.players.map((p) => (
              <MenuRow key={p.id} p={p} edit={edits.get(p.id)} onEdit={(e) => edit(p.id, e)} />
            ))}
          </ul>
        </Sheet>
      )}
    </section>
  );
}
