/**
 * The learning partner on the learning screen (docs/02 §10.8, T6-14): her picture and a word, the
 * choice of the partner among the club's French speakers, and after a session her reading of an
 * example and the affinity of the day.
 * @see docs/02_gdd.md §10.8
 */
import type { VocabItem } from '@etoile/learning';
import type { ClubRef, EventOutcome, PartnerData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { StagePicture } from '../stage/Stage.tsx';
import { partnerLine, pickBy } from './partnerLines.ts';

/** What the learning screen asks of the save about the partner. */
export interface PartnerApi {
  readonly data: PartnerData;
  readonly club: Pick<ClubRef, 'colors'>;
  choose(player: string | null): Promise<void>;
  /** A session ended: today's affinity (once a day). */
  session(): Promise<EventOutcome | undefined>;
}

export function PartnerBox({
  api,
  moment,
  word,
  outcome,
  onSpeak,
}: {
  api: PartnerApi;
  /** GREET before a session, DONE after one. */
  moment: 'GREET' | 'DONE';
  /** A learned word (her example after a session). */
  word?: VocabItem | undefined;
  outcome?: EventOutcome | undefined;
  onSpeak?: ((text: string) => void) | undefined;
}) {
  const { data } = api;
  const p = data.partner;
  const key = `${p?.playerId ?? ''}:${moment}:${word?.id ?? ''}`;
  const said = pickBy(data.lines[moment], key);
  const example = moment === 'DONE' && word ? partnerLine(pickBy(data.lines.EXAMPLE, key) ?? '', word) : undefined;
  return (
    <section className="partner card" aria-label={t('partner.heading')}>
      {p ? (
        <div className="partner-row">
          <div className="partner-picture">
            <StagePicture who={p} club={api.club} />
          </div>
          <div className="partner-lines">
            <p>
              <strong>{p.name}</strong>「{said}」
            </p>
            {example && (
              <p>
                {example}
                {onSpeak && word?.exampleFr && (
                  <button type="button" onClick={() => onSpeak(word.exampleFr!)} aria-label={t('partner.read')}>
                    🔊
                  </button>
                )}
              </p>
            )}
            {outcome?.lines.map((l, i) => (
              <p key={i} className="muted">
                {t('partner.affinity', { name: l.name, n: l.points })}
                {l.levelUp ? ` ${t('partner.levelUp', { n: l.level })}` : ''}
              </p>
            ))}
            {moment === 'GREET' && data.affinityOn && <p className="muted">{t(data.givenToday ? 'partner.given' : 'partner.bonus')}</p>}
          </div>
        </div>
      ) : (
        <p className="muted">{t(data.choices.length ? 'partner.none' : 'partner.noSpeakers')}</p>
      )}
      {data.choices.length > 0 && (
        <label>
          {t('partner.choose')}
          <select value={p?.playerId ?? ''} onChange={(e) => void api.choose(e.target.value || null)}>
            <option value="">{t('partner.nobody')}</option>
            {data.choices.map((c) => (
              <option key={c.playerId} value={c.playerId}>
                {c.name}（{c.position}・Lv{c.level}）
              </option>
            ))}
          </select>
        </label>
      )}
    </section>
  );
}
