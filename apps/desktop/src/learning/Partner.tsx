/**
 * The learning partner on the learning screen (docs/02 §10.8, T6-14): her picture and a word, the
 * choice of the partner among the main characters (T12-07: any of the 16, on the club or not; T24-02:
 * their face cards, and the club's French speakers for this save), and after a session her reading
 * of an example and the affinity of the day.
 * @see docs/02_gdd.md §10.8, §10.10
 */
import { useState } from 'react';
import type { VocabItem } from '@etoile/learning';
import type { ClubRef, EventOutcome, PartnerData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { StagePicture } from '../stage/Stage.tsx';
import { partnerLine, pickBy } from './partnerLines.ts';
import { Button } from '../ui/controls.tsx';
import { Icon } from '../ui/icons/index.ts';
import { PartnerPick } from './PartnerPick.tsx';

/** What the learning screen asks of the save about the partner. */
export interface PartnerApi {
  readonly data: PartnerData;
  readonly club: Pick<ClubRef, 'colors'>;
  /** Names the partner (a main character's content id; null: none). */
  choose(character: string | null): Promise<void>;
  /** Names one of the club's French speakers, for this save alone (T24-02). */
  choosePlayer?(player: string): Promise<void>;
  /** A session ended: today's affinity (once a day). */
  session(): Promise<EventOutcome | undefined>;
}

/** The partner box of the learning screen. @see docs/02_gdd.md §10.8 */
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
  const [picking, setPicking] = useState(false);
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
            <p data-dialogue>
              <strong>{p.name}</strong>「{said}」
            </p>
            {example && (
              <p>
                {example}
                {onSpeak && word?.exampleFr && (
                  <button type="button" className="partner-speak" onClick={() => onSpeak(word.exampleFr!)} aria-label={t('partner.read')}>
                    <Icon name="speaker" size={20} />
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
            {moment === 'GREET' && data.affinityOn && <p className="muted">{t(!data.bonusHere ? 'partner.notHere' : data.givenToday ? 'partner.given' : 'partner.bonus')}</p>}
          </div>
        </div>
      ) : (
        <p className="muted">{t('partner.none')}</p>
      )}
      {data.choices.length > 0 && (
        // T24-02: the mains' face cards and the club's French speakers, in a sheet.
        <Button variant="secondary" className="partner-pick" onClick={() => setPicking(true)}>
          {t(p ? 'partner.change' : 'partner.pick')}
        </Button>
      )}
      {picking && (
        <PartnerPick
          data={data}
          club={api.club}
          onMain={(k) => {
            setPicking(false);
            void api.choose(k);
          }}
          onPlayer={(id) => {
            setPicking(false);
            void api.choosePlayer?.(id);
          }}
          onNone={() => {
            setPicking(false);
            void api.choose(null);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </section>
  );
}
