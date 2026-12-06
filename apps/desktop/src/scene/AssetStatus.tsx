/**
 * The asset status (docs/12 §7): by scene, the assets in use, the missing ones with what is shown
 * instead, and the generator prompt to copy (the game never calls a generator, rule 8).
 * @see docs/12_assets.md §7, §9
 */
import { useMemo, useState } from 'react';
import { allNeeds, bgCandidates, bgmCandidates, has, parseName, promptFor, sceneNeeds, type Need } from '@etoile/assets';
import { t, type MessageKey } from '../i18n/index.ts';
import { director } from './director.ts';
import { Button, Toggle } from '../ui/controls.tsx';

const EXT = { bg: 'png', bgm: 'mp3', jingle: 'mp3', fx: 'mp4' } as const;

/** What is shown instead of a missing name (the first fallback with a file), or undefined. */
export function standIn(n: Need): string | undefined {
  const { manifest: m, vocabulary: v } = director.provider;
  const p = parseName(n.kind, `${n.key}.${EXT[n.kind]}`, v);
  if (!p.ok) return undefined;
  const keys =
    n.kind === 'bg'
      ? bgCandidates(p.parts.location!, p.parts.time!, p.parts.weather ?? '', v)
      : n.kind === 'bgm'
        ? bgmCandidates(p.parts.scene!, p.parts.mood ?? '', v)
        : [n.key];
  return keys.find((k) => k !== n.key && (m[n.kind][k]?.length ?? 0) > 0);
}

function Row({ n, onCopy, copied }: { n: Need; onCopy: (n: Need) => void; copied: boolean }) {
  const { manifest: m, vocabulary: v, prompts } = director.provider;
  const entries = m[n.kind][n.key] ?? [];
  const thumb = n.kind === 'bg' ? entries[0]?.thumb : undefined;
  const instead = entries.length ? undefined : standIn(n);
  return (
    <li className={`ds-rowcard asset-row ${entries.length ? 'have' : 'missing'}`}>
      {thumb && <img className="asset-thumb" src={director.provider.url(thumb)} alt="" loading="lazy" />}
      <span className="ds-chip-static asset-kind">{t(`assets.kind.${n.kind}` as MessageKey)}</span>
      <code>{n.key}</code>
      {entries.length ? (
        <span className="asset-state">{t('assets.inUse', { n: entries.length })}</span>
      ) : (
        <>
          <span className="asset-state">
            {instead ? t('assets.instead', { name: instead }) : t(n.kind === 'bg' ? 'assets.gradient' : n.kind === 'fx' ? 'assets.banner' : 'assets.silent')}
          </span>
          <details className="asset-prompt">
            <summary>{t('assets.prompt')}</summary>
            <p>{t('assets.upload', { folder: `raw_assets/${n.kind}/`, name: `${n.key}.${EXT[n.kind]}` })}</p>
            <p className="prompt-text">{promptFor(n.kind, n.key, v, prompts)}</p>
          </details>
          <Button variant="secondary" className="asset-copy" onClick={() => onCopy(n)}>
            {copied ? t('assets.copied') : t('assets.copy')}
          </Button>
        </>
      )}
    </li>
  );
}

/** The asset status screen of the settings. @see docs/12_assets.md §7 */
export function AssetStatus({ onBack }: { onBack: () => void }) {
  const { manifest: m, vocabulary: v, scenes, prompts } = director.provider;
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const byScene = useMemo(() => sceneNeeds(v, scenes), [v, scenes]);
  const all = useMemo(() => allNeeds(v, scenes), [v, scenes]);
  const required = all.filter((n) => !n.optional);
  const copy = (n: Need) => {
    const text = promptFor(n.kind, n.key, v, prompts);
    void navigator.clipboard?.writeText(text).then(
      () => setCopied(`${n.kind}:${n.key}`),
      () => setCopied(null),
    );
  };
  return (
    <section className="asset-status ds-asset-status" aria-label={t('assets.heading')}>
      <h2>{t('assets.heading')}</h2>
      <p>
        {t('assets.summary', {
          have: all.filter((n) => has(m, n)).length,
          total: all.length,
          haveRequired: required.filter((n) => has(m, n)).length,
          required: required.length,
          size: (m.totalBytes / 1048576).toFixed(1),
        })}
      </p>
      <p className="hint">{t('assets.how')}</p>
      <Toggle label={t('assets.onlyMissing')} checked={onlyMissing} onChange={setOnlyMissing} />
      {Object.entries(byScene).map(([scene, needs]) => {
        const shown = needs.filter((n) => !onlyMissing || !has(m, n));
        const req = shown.filter((n) => !n.optional);
        const opt = shown.filter((n) => n.optional);
        const missing = needs.filter((n) => !n.optional && !has(m, n)).length;
        return (
          <details key={scene} className="asset-scene" open={scene === 'stage'}>
            <summary>
              {t(`assets.scene.${scene}` as MessageKey)} <small>{t('assets.missingCount', { n: missing })}</small>
            </summary>
            <ul className="ds-rowcards">
              {req.map((n) => (
                <Row key={`${n.kind}:${n.key}`} n={n} onCopy={copy} copied={copied === `${n.kind}:${n.key}`} />
              ))}
            </ul>
            {opt.length > 0 && (
              <details className="asset-optional">
                <summary>{t('assets.optional', { n: opt.length })}</summary>
                <ul className="ds-rowcards">
                  {opt.map((n) => (
                    <Row key={`${n.kind}:${n.key}`} n={n} onCopy={copy} copied={copied === `${n.kind}:${n.key}`} />
                  ))}
                </ul>
              </details>
            )}
          </details>
        );
      })}
      <Button onClick={onBack}>{t('assets.back')}</Button>
    </section>
  );
}
