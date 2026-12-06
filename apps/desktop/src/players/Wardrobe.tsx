/**
 * A player's outfits (docs/02 §11.3, T6-15): what she has, how to get the rest (an affinity level,
 * the Étoile Bowl, an event, étoiles), and what she wears on days off and nights. The pictures are
 * the user's own MAIN variants (docs/11 §3.2); an outfit without one is shown as such.
 * @see docs/02_gdd.md §11.3
 */
import { useEffect, useState } from 'react';
import type { WardrobeData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { Icon } from '../ui/icons/index.ts';
import { Explain } from '../ui/Explain.tsx';

export interface WardrobeApi {
  load(): Promise<WardrobeData>;
  dress(outfit: string | null): Promise<WardrobeData>;
  /** 'OK', 'SHORT' (not enough étoiles) or a refusal. */
  buy(outfit: string, cost: number): Promise<string>;
  /** The étoiles in the learning wallet (null without learning data). */
  etoiles(): Promise<number | null>;
}

const howText = (u: WardrobeData['outfits'][number]['unlock']) =>
  u.type === 'LEVEL' ? t('wardrobe.how.LEVEL', { n: u.level }) : u.type === 'ETOILE' ? t('wardrobe.how.ETOILE', { n: u.cost }) : t(`wardrobe.how.${u.type}`);

export function Wardrobe({ api }: { api: WardrobeApi }) {
  const [data, setData] = useState<WardrobeData | null>(null);
  const [etoiles, setEtoiles] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const refresh = async () => {
    setData(await api.load());
    setEtoiles(await api.etoiles());
  };
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!data) return <p>{t('app.loading')}</p>;
  const buy = async (outfit: string, cost: number) => {
    const r = await api.buy(outfit, cost);
    setMessage(r === 'OK' ? t('wardrobe.bought') : r === 'SHORT' ? t('wardrobe.short') : t('wardrobe.refused'));
    await refresh();
  };
  return (
    <section className="wardrobe" aria-label={t('wardrobe.heading')}>
      <Explain>
        <p className="help">{t('wardrobe.note')}</p>
      </Explain>
      {etoiles !== null && <p>{t('wardrobe.etoiles', { n: Math.floor(etoiles) })}</p>}
      {message && <p role="status">{message}</p>}
      <ul className="wardrobe-list">
        {data.outfits.map((o) => (
          // A card an outfit (T11-10): the name, then what it takes and whether there is a picture, as tags.
          <li key={o.id} className={`wardrobe-item ${o.unlocked ? 'unlocked' : 'locked'}`}>
            <span className="wardrobe-name">
              {!o.unlocked && <Icon name="lock" size={16} />} {o.name}
            </span>
            <span className="wardrobe-tags">
              <span className={`tag ${o.unlocked ? 'tag-have' : ''}`}>{o.unlocked ? t('wardrobe.have') : howText(o.unlock)}</span>
              {o.months && <span className="tag">{t('wardrobe.months', { m: o.months.join('・') })}</span>}
              <span className="tag">{o.picture ? t('wardrobe.picture') : t('wardrobe.noPicture')}</span>
            </span>
            {data.mine && o.unlocked && o.unlock.type !== 'BASE' && (
              <button type="button" aria-pressed={data.dress === o.id} onClick={() => void api.dress(data.dress === o.id ? null : o.id).then(setData)}>
                {t(data.dress === o.id ? 'wardrobe.undress' : 'wardrobe.dress')}
              </button>
            )}
            {data.mine && !o.unlocked && o.unlock.type === 'ETOILE' && etoiles !== null && (
              <button type="button" disabled={etoiles < o.unlock.cost} onClick={() => void buy(o.id, (o.unlock as { cost: number }).cost)}>
                {t('wardrobe.buy', { n: o.unlock.cost })}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
