/**
 * The Paris map (ADR-021, T15-06, docs/06 §4.15): a hand-drawn Paris (the ring road, the Seine) with
 * a light for each outing spot. Lit (gold) when open; a lock and the words still to learn when
 * not. Below, the districts as rows (the controls, 44 px); one opens a sheet with its words.
 * @see docs/02_gdd.md §10.12 の4, docs/06_ui_ux.md §4.15
 */
import { useEffect, useState } from 'react';
import type { DistrictView } from './paris.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { Icon } from '../ui/icons/index.ts';
import { t, type MessageKey } from '../i18n/index.ts';

/** Where each spot sits on the drawing (viewBox 0 0 360 280); places outside Paris at the edges. */
export const DISTRICT_AT: Readonly<Record<string, readonly [number, number]>> = {
  night_view: [186, 58],
  onsen: [196, 18],
  cinema: [214, 96],
  night_pool: [142, 84],
  night_drive: [112, 108],
  aquarium: [84, 142],
  amusement_park: [170, 118],
  cruise: [204, 138],
  shopping: [250, 118],
  food_stall: [284, 150],
  museum: [150, 152],
  cafe: [176, 178],
  bowling: [156, 214],
  gym: [276, 214],
  beach: [36, 44],
  drive: [36, 236],
};

/** The outline (the ring road) and the Seine, drawn by hand (no map data, ADR-021). */
const RING = 'M60 140 C60 80 120 40 190 40 C262 40 316 82 318 140 C320 200 270 248 190 250 C112 252 60 204 60 140 Z';
const SEINE = 'M330 196 C292 178 270 150 238 140 C206 130 184 132 160 140 C134 148 112 150 96 166 C82 180 64 196 40 200';

/** The map: the drawing and the rows; `focus` opens a district at once (from the outing screen). */
export function ParisMap({ load, focus }: { load: () => Promise<DistrictView[]>; focus?: string }) {
  const [districts, setDistricts] = useState<DistrictView[] | null>(null);
  const [open, setOpen] = useState<string | null>(focus ?? null);
  useEffect(() => {
    void load().then(setDistricts, () => setDistricts([]));
  }, [load]);
  if (!districts) return <p className="muted">{t('app.loading')}</p>;
  const lit = districts.filter((d) => d.open).length;
  const shown = districts.find((d) => d.id === open);
  return (
    <section className="paris-map" aria-label={t('paris.heading')}>
      <p className="help">{t('paris.help', { lit, n: districts.length })}</p>
      <svg className="paris-drawing" viewBox="0 0 360 280" aria-hidden="true">
        <path className="paris-ring" d={RING} />
        <path className="paris-seine" d={SEINE} />
        {districts.map((d) => {
          const at = DISTRICT_AT[d.id];
          if (!at) return null;
          return (
            <g key={d.id} className={`paris-spot ${d.open ? 'lit' : 'locked'}`} transform={`translate(${at[0]} ${at[1]})`} onClick={() => setOpen(d.id)}>
              <circle r={13} />
              {d.open ? <circle className="paris-glow" r={18} /> : <text className="paris-left" y={4}>{d.left}</text>}
              <text className="paris-label" y={26}>
                {t(`paris.short.${d.id}` as MessageKey)}
              </text>
            </g>
          );
        })}
      </svg>
      <ul className="ds-rowcards paris-list" aria-label={t('paris.districts')}>
        {districts.map((d) => (
          <li key={d.id}>
            <button type="button" className={`ds-rowcard paris-row ${d.open ? 'lit' : 'locked'}`} onClick={() => setOpen(d.id)}>
              <Icon name={d.open ? 'star' : 'lock'} size={18} />
              <span className="ds-rowcard-main">
                <b>{d.name}</b>
                <span className="muted">{d.open ? (d.initial ? t('paris.openFirst') : t('paris.open')) : t('paris.left', { n: d.left })}</span>
              </span>
              <span className="ds-num">{t('paris.count', { learned: d.learned, n: d.words.length })}</span>
            </button>
          </li>
        ))}
      </ul>
      {shown && (
        <Sheet title={shown.name} onClose={() => setOpen(null)} className="paris-sheet">
          <p>{shown.open ? (shown.initial ? t('paris.openFirst') : t('paris.open')) : t('paris.leftLong', { n: shown.left, need: shown.need })}</p>
          <ul className="paris-words" aria-label={t('paris.words')}>
            {shown.list.map((w) => (
              <li key={w.itemId} className={w.learned ? 'learned' : undefined}>
                {w.learned ? <Icon name="check" size={16} /> : <span className="paris-dot" aria-hidden="true" />}
                <span lang="fr">{w.lemma}</span>
                <span className="muted">{w.meaning}</span>
                {w.learned && <span className="visually-hidden">{t('paris.learned')}</span>}
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </section>
  );
}
