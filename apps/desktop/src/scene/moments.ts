/**
 * The moments of a turn's processing shown over the screen (docs/12 §7, T7-03): an ability the
 * user's players learned (in gold, with who learned what), a title, a playoff berth.
 * @see docs/06_ui_ux.md §3.1, docs/12_assets.md §7
 */
import type { AdvanceData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';

type AbilityKind = NonNullable<AdvanceData['abilities']>[number]['kind'];
/** An ability gained (a lost one, a failed lesson or a red one overcome is not a gold moment). */
const GAINED: ReadonlySet<AbilityKind> = new Set<AbilityKind>([
  'EPIPHANY',
  'PROMOTION',
  'AWAKENING',
  'TAUGHT',
]);

export interface Moment {
  readonly event: 'ability' | 'champion' | 'playoff_berth';
  readonly detail?: string;
}

export function turnMoments(r: AdvanceData, userAbbr: string | undefined): Moment[] {
  const out: Moment[] = [];
  if (userAbbr && r.champion === userAbbr) out.push({ event: 'champion' });
  else if (r.from === 'W18' && r.userInPlayoffs) out.push({ event: 'playoff_berth' });
  const gained = (r.abilities ?? []).filter((x) => GAINED.has(x.kind));
  if (gained.length)
    out.push({
      event: 'ability',
      detail: gained
        .map((x) => t('fx.abilityDetail', { name: x.name, ability: x.ability }))
        .join(t('list.sep')),
    });
  return out;
}
