/**
 * The characters (docs/06 §4.14, docs/02 §11.1–11.2, T6-08): a gallery of the twenty-two unique
 * characters (the main fifteen on top, then the other clubs' seven) and the club's generated players;
 * a profile; the album and the recollection. Affinity and knacks join the profile with T6-09 / T6-11.
 * @see docs/06_ui_ux.md §4.14
 */
import { useEffect, useState } from 'react';
import type { AlbumData, CharactersData, ClubRef, MemorialData } from '../ipc/protocol.ts';
import { t } from '../i18n/index.ts';
import { tk } from '../players/parts.tsx';
import { PlayerPicture } from '../players/Portrait.tsx';
import { ArtImage } from '../art/ArtImage.tsx';
import { Album } from '../album/Album.tsx';
import { ImageViewer, type ViewerItem } from '../art/ImageViewer.tsx';
import type { MemorialActions } from '../album/Memorials.tsx';
import { StaffCard, StaffProfile } from './Staff.tsx';
import { Button } from '../ui/controls.tsx';
import { Tabs } from '../ui/Tabs.tsx';

type Unique = CharactersData['unique'][number];
type Tab = 'list' | 'album';
/** The open profile of the staff (T9-08); a character's is her content id. */
const STAFF = '#staff';

function Card({ name, sub, club, who, onOpen, showcase = false }: { name: string; sub: string; club: Pick<ClubRef, 'colors'>; who: Unique | CharactersData['generated'][number]; onOpen?: () => void; showcase?: boolean }) {
  // The named characters are a showpiece (T11-03): her own light behind her.
  const body = (
    <>
      {who.portrait ? <PlayerPicture p={{ portrait: who.portrait, art: who.art, jersey: who.jersey }} slot="CARD" club={club} size={110} {...(showcase ? { showcase: name } : {})} /> : null}
      <span className="character-name">{name}</span>
      <span className="muted">{sub}</span>
    </>
  );
  const cls = showcase ? 'character-card showpiece' : 'character-card';
  return <li>{onOpen ? <button type="button" className={cls} onClick={onOpen}>{body}</button> : <div className={cls}>{body}</div>}</li>;
}

/** The FACE SHEET (T7-17): her face in English, for the memorial and event prompts. */
function FaceSheet({ c, onSave }: { c: Unique; onSave: (id: string, text: string) => void }) {
  const [text, setText] = useState(c.profile.faceSheet);
  useEffect(() => setText(c.profile.faceSheet), [c.profile.faceSheet]);
  return (
    <>
      <h3>{t('chars.faceSheet')}</h3>
      <p className="help">{t('chars.faceSheet.help')}</p>
      <textarea aria-label={t('chars.faceSheet')} rows={4} value={text} lang="en" onChange={(e) => setText(e.target.value)} />
      <Button variant="secondary" disabled={text.trim() === c.profile.faceSheet} onClick={() => onSave(c.id, text)}>
        {t('chars.faceSheet.save')}
      </Button>
    </>
  );
}

function Profile({ c, club, album, onBack, onFaceSheet }: { c: Unique; club: ClubRef; album: AlbumData | null; onBack: () => void; onFaceSheet?: (id: string, text: string) => void }) {
  const p = c.profile;
  const [m, d] = p.birthday.split('-');
  const pictures = album?.characters.find((x) => x.id === c.id)?.pictures ?? [];
  // Her album's pictures open full screen (T9-10).
  const [viewing, setViewing] = useState<number | null>(null);
  const items: ViewerItem[] = pictures.map((x) => ({ hash: x.hash, label: `${c.nickname}・${x.date}` }));
  const rows: [string, string][] = [
    [t('chars.club'), c.club ? c.club.name : t('chars.noClub')],
    [t('chars.position'), c.position],
    [t('chars.age'), t('chars.ageValue', { n: c.age })],
    [t('chars.birthday'), t('chars.birthdayValue', { m: Number(m), d: Number(d) })],
    [t('chars.height'), `${p.heightCm} cm`],
    [t('chars.hometown'), `${p.hometownJa}（${tk(`region.${p.region}`)}）`],
    [t('chars.personality'), p.personalityJa],
    [t('chars.hobbies'), p.hobbiesJa.join('、')],
    [t('chars.likes'), p.likesJa.join('、')],
    [t('chars.dislikes'), p.dislikesJa.join('、')],
    [t('chars.catchphrase'), `「${p.catchphraseJa}」`],
    [t('chars.looks'), [p.looks.hairJa, t('chars.eyes', { eyes: p.looks.eyesJa }), p.looks.skinJa, p.looks.bodyJa, p.looks.vibeJa].filter(Boolean).join('・')],
  ];
  if (p.speaksFrench) rows.push([t('chars.french'), t('chars.frenchYes')]);
  if (p.rivalOf) rows.push([t('chars.rivalOf'), p.rivalOf]);
  return (
    <section className="character-profile" aria-label={t('chars.profile', { name: c.nickname })}>
      <Button className="character-back" onClick={onBack}>
        {t('chars.back')}
      </Button>
      <div className="character-profile-top">
        {c.portrait ? <PlayerPicture p={{ portrait: c.portrait, art: c.art, jersey: c.jersey }} slot="CARD" club={c.club ?? club} size={220} label={c.nameJa} showcase={c.nickname} /> : null}
        <div>
          <h2>
            {c.nameJa}（{c.nickname}）
          </h2>
          {/* Her facts as row cards in a white panel (T12-16, instead of a table): the label small, the value bold. */}
          <ul className="ds-rowcards character-facts ds-panel" aria-label={t('chars.facts', { name: c.nickname })}>
            {rows.map(([k, v]) => (
              <li key={k} className="ds-rowcard character-fact">
                <span className="character-fact-label">{k}</span>
                <b className="character-fact-value">{v}</b>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <h3>{t('chars.background')}</h3>
      <p>{p.backgroundJa}</p>
      <h3>{t('chars.goal')}</h3>
      <p>{p.goalJa}</p>
      <h3>{t('chars.story')}</h3>
      <p>{p.storyJa}</p>
      {c.role === 'MAIN' && onFaceSheet ? <FaceSheet c={c} onSave={onFaceSheet} /> : null}
      <h3>{t('chars.album', { n: pictures.length })}</h3>
      {viewing !== null && <ImageViewer items={items} start={viewing} onClose={() => setViewing(null)} />}
      {pictures.length === 0 ? (
        <p className="muted">{t('album.noPictures')}</p>
      ) : (
        <ul className="album-grid">
          {pictures.map((x, i) => (
            <li key={x.hash}>
              <button type="button" aria-label={t('visual.imageOpen', { name: items[i]!.label })} onClick={() => setViewing(i)}>
                <ArtImage hash={x.hash} crop={null} width={96} height={128} label="" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The characters: the gallery, a profile, the album. @see docs/06_ui_ux.md §4.14 */
export function Characters({
  data,
  album,
  onReplay,
  onFaceSheet,
  memorials,
  memorialActions,
  initialTab = 'list',
}: {
  /** The tab it opens on (the album from a player's detail, T12-14). */
  initialTab?: Tab;
  data: CharactersData;
  album: AlbumData | null;
  onReplay?: (eventId: string) => void;
  onFaceSheet?: (id: string, text: string) => void;
  memorials?: MemorialData | null;
  memorialActions?: MemorialActions;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [open, setOpen] = useState<string | null>(null);
  if (open === STAFF)
    return <StaffProfile club={data.userClub} faceSheet={data.staff.faceSheet} onBack={() => setOpen(null)} {...(onFaceSheet ? { onFaceSheet } : {})} />;
  const shown = open ? data.unique.find((c) => c.id === open) : undefined;
  if (shown) return <Profile c={shown} club={data.userClub} album={album} onBack={() => setOpen(null)} {...(onFaceSheet ? { onFaceSheet } : {})} />;
  const mains = data.unique.filter((c) => c.role === 'MAIN');
  const rivals = data.unique.filter((c) => c.role === 'RIVAL');
  return (
    <section className="characters" aria-label={t('chars.heading')}>
      <Tabs tabs={(['list', 'album'] as const).map((x) => ({ id: x, label: t(`chars.tab.${x}`) }))} value={tab} onChange={setTab} label={t('chars.heading')} />
      {tab === 'album' ? (
        album ? (
          <Album data={album} {...(onReplay ? { onReplay } : {})} {...(memorials && memorialActions ? { memorials, memorialActions } : {})} />
        ) : (
          <p>{t('app.loading')}</p>
        )
      ) : (
        <>
          <h3>{t('chars.mains', { n: mains.length })}</h3>
          <ul className="character-grid">
            {mains.map((c) => (
              <Card key={c.id} name={c.nickname} sub={`${c.position}・${t('chars.ageValue', { n: c.age })}`} club={c.club ?? data.userClub} who={c} onOpen={() => setOpen(c.id)} showcase />
            ))}
          </ul>
          <h3>{t('chars.rivals', { n: rivals.length })}</h3>
          <ul className="character-grid">
            {rivals.map((c) => (
              <Card key={c.id} name={c.nickname} sub={`${c.club?.abbr ?? '—'} ${c.position}`} club={c.club ?? data.userClub} who={c} onOpen={() => setOpen(c.id)} />
            ))}
          </ul>
          <h3>{t('chars.staff')}</h3>
          <StaffCard club={data.userClub} onOpen={() => setOpen(STAFF)} />
          <h3>{t('chars.generated', { n: data.generated.length })}</h3>
          <ul className="character-grid small">
            {data.generated.map((g) => (
              <Card key={g.playerId} name={g.name} sub={`${g.position}・${t('chars.ageValue', { n: g.age })}`} club={data.userClub} who={g} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
