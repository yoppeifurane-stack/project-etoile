/**
 * The race screen's moments (T12-06, ADR-016, docs/06 §5): a big band over the field for a
 * touchdown, a sack and an interception with a sound; an ability's cut-in (her face, the ability's
 * name, its rarity's colour and shape); and the MVP after the game (her picture large, her numbers
 * and a line). Reduced motion: no band over the field, the cut-in as a still band, the MVP still.
 * The game is the engine's: these only show what the plays already hold.
 * @see docs/06_ui_ux.md §5, docs/adr/ADR-016-phase12-training-and-rewards.md
 */
import { reducedMotion } from '../ui/motion/index.tsx';
import { useEffect, useState } from 'react';
import { cutInMs, feel } from '../ui/feel.ts';
import type { ClubRef, MatchFace, MatchMvp, PlayView } from '../ipc/protocol.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { FaceRing } from '../ui/game.tsx';
import { PlayerPicture } from '../players/Portrait.tsx';
import { playSe } from '../stage/audio.ts';
import { useArt } from '../art/library.ts';
import { playVoice } from '../audio/voice.ts';

const tk = (k: string, v?: Readonly<Record<string, string | number>>) => t(k as MessageKey, v);

/** How long a band or a cut-in stays (ms). */
export const FX_MS = 1600;

export { reducedMotion } from '../ui/motion/index.tsx';

export type FlashKind = 'TOUCHDOWN' | 'SACK' | 'INTERCEPTION';

/** A play's big moment, if any: a touchdown, a sack, an interception. */
export function flashOf(p: PlayView): FlashKind | null {
  if (p.scoreType === 'TOUCHDOWN') return 'TOUCHDOWN';
  if (p.result === 'INTERCEPTION') return 'INTERCEPTION';
  if (p.result === 'SACK') return 'SACK';
  return null;
}

export interface RaceMoment {
  readonly key: number;
  readonly flash: FlashKind | null;
  /** For the band: the side that made the moment (the scorer, the defense). */
  readonly side: 'HOME' | 'AWAY';
  readonly ability?: PlayView['abilities'][number];
  /** A main character's big play (T20-04): her picture across the field. */
  readonly star?: NonNullable<PlayView['star']>;
}

/**
 * The moment of the plays newly shown (the last one that has one): none when the viewer jumps
 * ahead (more than three plays at once, like the music's cues).
 */
export function raceMoment(plays: readonly PlayView[], from: number, to: number): RaceMoment | null {
  if (to - from > 3 || to <= from) return null;
  for (let i = to - 1; i >= Math.max(from, 0); i--) {
    const p = plays[i]!;
    const flash = flashOf(p);
    const ability = p.abilities[0];
    if (!flash && !ability && !p.star) continue;
    const defense = p.offense === 'HOME' ? 'AWAY' : 'HOME';
    return { key: p.no, flash, side: flash === 'TOUCHDOWN' || !flash ? p.offense : defense, ...(ability ? { ability } : {}), ...(p.star ? { star: p.star } : {}) };
  }
  return null;
}

/** The sound of a moment: the user's own touchdown has its jingle from the scene (`match.score`). */
export function momentSound(m: RaceMoment, userSide: 'HOME' | 'AWAY'): 'sack' | 'intercept' | 'touchdown' | 'cutin' | null {
  if (m.flash === 'SACK') return 'sack';
  if (m.flash === 'INTERCEPTION') return 'intercept';
  if (m.flash === 'TOUCHDOWN') return m.side === userSide ? null : 'touchdown';
  return m.ability ? 'cutin' : null;
}

/** The band over the field and the cut-in under it; a tap closes them. */
export function RaceFx({
  moment,
  faces,
  clubs,
  userSide,
  onDone,
}: {
  moment: RaceMoment;
  faces: Readonly<Record<string, MatchFace>>;
  clubs: Readonly<Record<'HOME' | 'AWAY', ClubRef>>;
  userSide: 'HOME' | 'AWAY';
  onDone: () => void;
}) {
  const still = reducedMotion();
  // A main character's cut-in (T20-04): `feel.json` cutInMs long; not with reduced motion.
  const [starOn, setStarOn] = useState(Boolean(moment.star) && !still);
  const lib = useArt();
  useEffect(() => {
    const se = momentSound(moment, userSide);
    // Her imported cut-in voice (T21-04, docs/12 §10.4); none, and only the sound.
    if (moment.star?.contentKey) playVoice(lib, moment.star.contentKey, 'cutin');
    if (moment.star && !still) feel('star_cutin', se ?? undefined);
    else if (se) playSe(se);
    const id = setTimeout(onDone, FX_MS);
    const off = setTimeout(() => setStarOn(false), cutInMs());
    return () => {
      clearTimeout(id);
      clearTimeout(off);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moment.key]);
  const star = moment.star;
  const starFace = star ? faces[star.playerId] : undefined;
  // The opponent's ace (T22-03) in her own club's colors.
  const starClub = star?.rival ? clubs[userSide === 'HOME' ? 'AWAY' : 'HOME'] : clubs[userSide];
  const club = clubs[moment.side];
  const a = moment.ability;
  const face = a ? faces[a.playerId] : undefined;
  return (
    <div className={`race-fx${still ? ' still' : ''}`}>
      {moment.flash && !still && (
        <div className={`race-flash flash-${moment.flash.toLowerCase()}`} style={{ ['--club' as string]: club.colors.primary }} aria-hidden="true">
          <span>{tk(`match.flash.${moment.flash}`)}</span>
        </div>
      )}
      {star && starOn && (
        <div
          className={`star-cutin${star.rival ? ' rival' : ''}`}
          style={{ ['--club' as string]: starClub.colors.primary, ['--cutin-ms' as string]: `${cutInMs()}ms` }}
          role="img"
          aria-label={t(star.rival ? 'match.rivalCutin' : 'match.starCutin', { player: star.name })}
        >
          {starFace && <PlayerPicture p={starFace} slot="CARD" club={starClub} size={120} label={star.name} />}
          {star.rival && <span className="star-cutin-tag">{t('rival.ace')}</span>}
          <span className="star-cutin-name">{star.name}</span>
        </div>
      )}
      {a && (
        <button type="button" className={`race-cutin ability-${a.rarity}`} onClick={onDone} aria-label={t('match.cutin', { player: a.player, ability: a.nameJa })}>
          {face && !still && (
            <FaceRing main size={64}>
              <PlayerPicture p={face} slot="ICON" club={club} size={58} label={a.player} />
            </FaceRing>
          )}
          <span className="race-cutin-text">
            <span className="race-cutin-player">{a.player}</span>
            <span className="race-cutin-ability">{t('match.cutinFired', { ability: a.nameJa })}</span>
          </span>
        </button>
      )}
    </div>
  );
}

/** Her numbers in a line (「22/31 284yd 2TD」…). */
export function mvpLine(m: MatchMvp): string {
  const n = (k: string) => m.line[k] ?? 0;
  switch (m.kind) {
    case 'PASS':
      return t('match.mvp.PASS', { cmp: n('pass_cmp'), att: n('pass_att'), yds: n('pass_yds'), td: n('pass_td'), int: n('pass_int') });
    case 'RUSH':
      return t('match.mvp.RUSH', { att: n('rush_att'), yds: n('rush_yds'), td: n('rush_td') });
    case 'REC':
      return t('match.mvp.REC', { rec: n('rec'), yds: n('rec_yds'), td: n('rec_td') });
    case 'DEF':
      return t('match.mvp.DEF', { tackles: n('tackles'), sacks: n('sacks'), ints: n('ints') });
    case 'KICK':
      return t('match.mvp.KICK', { made: n('fg_made'), att: n('fg_att'), long: n('fg_long') });
  }
}

/** Her line (one of a few for her kind of game, the same each time for her). */
export function mvpSay(m: MatchMvp): string {
  return tk(`match.mvp.say.${m.kind}.${m.playerId % 3}`);
}

/** Her pictures without the card's crop: the card shows the MAIN picture (her dress) instead. */
function withoutCard(art: NonNullable<MatchMvp['art']>): NonNullable<MatchMvp['art']> {
  const { CARD: _card, ...rest } = art;
  return rest;
}

/** The MVP after the game: her picture large, name, position, numbers and a line. */
export function MvpCard({ mvp, club }: { mvp: MatchMvp; club: Pick<ClubRef, 'colors' | 'abbr'> }) {
  return (
    <div className={`mvp-card${reducedMotion() ? ' still' : ''}`} style={{ ['--club' as string]: club.colors.primary }}>
      <span className="mvp-badge">{t('match.mvp.title')}</span>
      {/* A main character (T20-04): her picture dressed for the game (the MAIN variant over the card's crop). */}
      <PlayerPicture p={mvp.main && mvp.art?.MAIN ? { ...mvp, art: withoutCard(mvp.art) } : mvp} slot="CARD" club={club} size={96} label={mvp.name} />
      <span className="mvp-body">
        <strong className="mvp-name">{mvp.name}</strong>
        <span className="mvp-pos">
          {club.abbr} {mvp.position}
        </span>
        <span className="mvp-line">{mvpLine(mvp)}</span>
        <span className="mvp-say">{t('match.mvp.quote', { say: mvp.say ?? mvpSay(mvp) })}</span>
      </span>
    </div>
  );
}
