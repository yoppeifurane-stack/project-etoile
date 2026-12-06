/**
 * The lead on the title screen (ADR-011, T7-11): her own face (the content's appearance), her
 * number in the home uniform, and her catchphrase. The title has no save: all from the content.
 * @see docs/06_ui_ux.md §2
 */
import type { Appearance } from '@etoile/core';
import relationship from '../../../../content/relationship.json';
import league from '../../../../content/league.json';
import { t } from '../i18n/index.ts';
import { Portrait } from '../players/Portrait.tsx';
import { Showcase } from '../stage/Showcase.tsx';

interface LeadDef {
  readonly id: string;
  readonly nicknameJa: string;
  readonly catchphraseJa: string;
  readonly jersey?: number;
  readonly appearance?: Appearance;
}
const defs = import.meta.glob('../../../../content/characters/*.json', { eager: true, import: 'default' }) as Record<string, LeadDef>;
/** The lead's character file (by the id in relationship.json). */
export const LEAD: LeadDef | undefined = Object.values(defs).find((c) => c.id === relationship.lead.character);
const club = (league.teams as readonly { user?: boolean; colors: { primary: string; secondary: string; accent?: string } }[]).find((x) => x.user)!;

export function TitleLead() {
  if (!LEAD?.appearance) return null;
  return (
    <figure className="title-lead">
      {/* Big, in her own light (T11-04, as on the stage, T11-03). */}
      <Showcase seed={1} name={LEAD.nicknameJa} className="title-showcase">
      <Portrait
        seed={1}
        appearance={LEAD.appearance}
        club={club}
        {...(LEAD.jersey !== undefined ? { jersey: LEAD.jersey } : {})}
        uniform="HOME"
        expression="SMILE"
        size={360}
        label={LEAD.nicknameJa}
        backdrop={false}
      />
      </Showcase>
      <figcaption>{t('title.leadLine', { line: LEAD.catchphraseJa, name: LEAD.nicknameJa })}</figcaption>
    </figure>
  );
}
