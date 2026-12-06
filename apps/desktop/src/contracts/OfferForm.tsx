/**
 * The offer form of the contracts and the free agents (T4-05, T4-06): the salary (a number field),
 * the years (a switch up to five, a picker beyond) and the guarantee (a number field), then the send
 * button. The shared parts of the design rules (T12-16, docs/06 §3.2).
 * @see docs/02_gdd.md §7.4, §8.4, docs/06_ui_ux.md §3.2
 */
import type { ReactNode } from 'react';
import type { Offer } from '@etoile/core';
import { t } from '../i18n/index.ts';
import { Button, Picker, Segmented } from '../ui/controls.tsx';

/** A labelled number of a row card (the label, then the value in the number font). */
export function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="mg-item">
      {label} <b className="ds-num">{children}</b>
    </span>
  );
}

/** The form: one offer, sent with the button. @see docs/02 §8.4 */
export function OfferForm({
  label,
  offer,
  maxYears,
  submit,
  onChange,
  onSubmit,
}: {
  label: string;
  offer: Offer;
  maxYears: number;
  submit: string;
  onChange: (o: Offer) => void;
  onSubmit: () => Promise<void>;
}) {
  const years = Array.from({ length: maxYears }, (_, i) => i + 1).map((y) => ({ id: String(y), label: t('contracts.years', { n: y }) }));
  const pick = (v: string) => onChange({ ...offer, years: Number(v) });
  return (
    <form
      className="offer mg-offer"
      aria-label={label}
      onSubmit={async (e) => {
        e.preventDefault();
        await onSubmit();
      }}
    >
      <label className="mg-field">
        <span>{t('contracts.col.salary')}</span>
        <input type="number" step="0.05" min="0" value={offer.salary} onChange={(e) => onChange({ ...offer, salary: Number(e.target.value) })} />
      </label>
      <label className="mg-field">
        <span>{t('contracts.col.guarantee')}</span>
        <input
          type="number"
          step="5"
          min="0"
          max="100"
          value={offer.guarantee}
          onChange={(e) => onChange({ ...offer, guarantee: Number(e.target.value) })}
        />
      </label>
      {maxYears <= 5 ? (
        <Segmented className="mg-years" label={t('contracts.yearsLabel')} options={years} value={String(offer.years)} onChange={pick} />
      ) : (
        <Picker label={t('contracts.yearsLabel')} options={years} value={String(offer.years)} onChange={pick} />
      )}
      <Button type="submit" variant="primary">
        {submit}
      </Button>
    </form>
  );
}
