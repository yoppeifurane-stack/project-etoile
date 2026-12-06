/**
 * The style guide (T12-12, development only): every shared part of the design rules side by side,
 * with sample words. Opened by `/?styleguide` on the dev server (main.tsx); not in the product's menu.
 * @see docs/06_ui_ux.md 「デザインの決まり」
 */
import { useState, type ReactNode } from 'react';
import { t, type MessageKey } from '../i18n/index.ts';
import { Button, CommandTile, FilterChip, PageNav, Picker, Segmented, Toggle } from '../ui/controls.tsx';
import { ChoiceButton, FaceRing, GoldMark, MoraleBadge, NameTag, RarityFrame, RarityTag, SpeechBubble, StaminaGauge, StatRow, UpStamp, WeekBadge, WeekStrip } from '../ui/game.tsx';
import { Icon } from '../ui/icons/Icon.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { RankBadge, RANKS } from '../ui/status.tsx';

const s = (k: string) => t(`ds.guide.sample.${k}` as MessageKey);

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="ds-panel guide-block">
      <h3>{t(title as MessageKey)}</h3>
      <div className="guide-row">{children}</div>
    </section>
  );
}

const SWATCHES = [
  ['--ds-bg', '#F4F0FA'],
  ['--ds-ink', '#2A2340'],
  ['--ds-ink-2', '#6B6380'],
  ['--ds-violet-2', '#6A37B0'],
  ['--ds-violet-soft', '#F3ECFF'],
  ['--ds-gold-2', '#D9A93A'],
  ['--ds-up', '#3B82C4'],
  ['--ds-warn', '#B4541A'],
  ['--ds-danger', '#C2410C'],
  ['--ds-ok', '#2F9E5B'],
  ['--ds-bond', '#D2557A'],
  ['--ds-fem', '#B23A62'],
  ['--ds-masc', '#1F5FA8'],
  ['--ds-dark', '#2E2645'],
] as const;

export function StyleGuide() {
  const [strength, setStrength] = useState<'light' | 'normal' | 'hard'>('normal');
  const [filter, setFilter] = useState('all');
  const [sound, setSound] = useState(true);
  const [order, setOrder] = useState<'ovr' | 'age' | 'pos'>('ovr');
  const [page, setPage] = useState(0);
  const [sheet, setSheet] = useState(false);
  const days = s('days').split(',');
  return (
    <main className="style-guide">
      <h2>{t('ds.guide.title')}</h2>
      <Block title="ds.guide.buttons">
        <Button variant="primary" big chevron>
          {s('primary')}
        </Button>
        <Button variant="secondary">{s('secondary')}</Button>
        <Button variant="gold" big>
          {s('gold')}
        </Button>
        <Button>{s('plain')}</Button>
        <Button variant="primary" disabled>
          {s('primary')}
        </Button>
      </Block>
      <Block title="ds.guide.tiles">
        <div className="ds-tiles">
          <CommandTile icon="bubble" label={s('talk')} />
          <CommandTile icon="walk" label={s('outing')} />
          <CommandTile icon="heart" tone="heart" label={s('date')} />
          <CommandTile icon="whistle" label={s('coach')} />
          <CommandTile icon="book" label={s('french')} />
          <CommandTile icon="moon" tone="moon" label={s('rest')} />
        </div>
      </Block>
      <Block title="ds.guide.switches">
        <Segmented
          label={s('strength')}
          value={strength}
          onChange={setStrength}
          options={[
            { id: 'light', label: s('light') },
            { id: 'normal', label: s('normal') },
            { id: 'hard', label: s('hard') },
          ]}
        />
        <Segmented
          violet
          label={s('strength')}
          value={strength}
          onChange={setStrength}
          options={[
            { id: 'light', label: '×1' },
            { id: 'normal', label: '×2' },
            { id: 'hard', label: '×4' },
          ]}
        />
        <div className="ds-chips">
          {(['all', 'main', 'offense', 'defense'] as const).map((k) => (
            <FilterChip key={k} pressed={filter === k} onClick={() => setFilter(k)}>
              {s(k)}
            </FilterChip>
          ))}
        </div>
        <Toggle checked={sound} onChange={setSound} label={s('toggle')} note={s('toggleNote')} />
        <Picker
          label={s('pick')}
          value={order}
          onChange={setOrder}
          options={[
            { id: 'ovr', label: s('pickOvr') },
            { id: 'age', label: s('pickAge') },
            { id: 'pos', label: s('pickPos') },
          ]}
        />
      </Block>
      <Block title="ds.guide.badges">
        <WeekBadge week={12} />
        <StaminaGauge value={72} />
        <StaminaGauge value={45} />
        <StaminaGauge value={18} />
        {([1, 3, 4, 5] as const).map((l) => (
          <MoraleBadge key={l} level={l} />
        ))}
        <WeekStrip days={days.map((d, i) => ({ label: d, kind: i === 5 ? 'game' : i === 6 ? 'off' : 'practice', today: i === 2 }))} />
      </Block>
      <Block title="ds.guide.status">
        <div className="guide-ranks">
          {RANKS.map((r) => (
            <RankBadge key={r} rank={r} size="lg" />
          ))}
        </div>
        <div className="guide-stats">
          <StatRow label={s('speed')} icon="speed" value={84} rank="A" />
          <StatRow label={s('catch')} icon="ball" value={61} rank="C" delta={3} />
          <StatRow label={s('catch')} icon="ball" value={38} rank="E" />
        </div>
      </Block>
      <Block title="ds.guide.people">
        <NameTag name={s('name')} position="WR" jersey={11} />
        <FaceRing main size={56}>
          <Icon name="person" size={32} />
        </FaceRing>
        <FaceRing size={56}>
          <Icon name="person" size={32} />
        </FaceRing>
        <GoldMark>{s('focus')}</GoldMark>
        <GoldMark>{s('mainMark')}</GoldMark>
        <GoldMark>{s('rankUp')}</GoldMark>
        <UpStamp />
      </Block>
      <Block title="ds.guide.talk">
        <div className="guide-talk">
          <ChoiceButton effects={[{ kind: 'bond', text: '+2' }]}>{s('choice1')}</ChoiceButton>
          <ChoiceButton effects={[{ kind: 'stamina', text: '+10' }]}>{s('choice2')}</ChoiceButton>
          <SpeechBubble name={s('name')}>{s('line')}</SpeechBubble>
        </div>
      </Block>
      <Block title="ds.guide.rarity">
        {(['R', 'SR', 'SSR'] as const).map((r, i) => (
          <RarityFrame key={r} rarity={r} selected={i === 2} className="guide-rarity">
            <RarityTag rarity={r} />
          </RarityFrame>
        ))}
      </Block>
      <Block title="ds.guide.pages">
        <PageNav page={page} pages={6} onPage={setPage} />
        <Button variant="secondary" onClick={() => setSheet(true)}>
          {s('sheet')}
        </Button>
        {sheet && (
          <Sheet title={s('sheet')} onClose={() => setSheet(false)}>
            <p>{s('sheetText')}</p>
          </Sheet>
        )}
      </Block>
      <Block title="ds.guide.colors">
        <div className="guide-swatches">
          {SWATCHES.map(([v, hex]) => (
            <span key={v} className="guide-swatch">
              <span style={{ background: `var(${v})` }} />
              <code>{hex}</code>
            </span>
          ))}
        </div>
      </Block>
    </main>
  );
}
