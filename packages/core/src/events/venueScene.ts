/**
 * The scene of a visit to an intimate spot (ADR-018, docs/02 §11.13, T13-02): from the templates,
 * the opening, her line about the place, her line of her personality, the GM's answer — four lines
 * — and one choice; then what the choice does (the affinity on top of the visit's, her reply). The
 * stage is her affinity level (FRIEND / CLOSE / BOND) or dating (LOVER, romance 2); a line above
 * the save's romance setting is never said. Pure; the draws on their own stream.
 * @see docs/02_gdd.md §11.13
 */
import { hash64 } from '@etoile/engine';
import type { SceneChoice, SceneLine, SceneLines, SceneStage, VenueId } from '@etoile/content';

export interface VenueSceneInput {
  readonly seed: bigint;
  readonly date: string;
  readonly slot: string;
  readonly venue: VenueId;
  readonly partner: { readonly playerId: string; readonly personality: string; readonly level: number; readonly dating: boolean };
  /** The save's romance setting (0–2). */
  readonly romance: number;
}

export interface VenueSceneLine {
  readonly speaker: 'NARRATION' | 'A' | 'GM';
  readonly textJa: string;
  readonly expression?: string;
}

export interface VenueScene {
  readonly stage: SceneStage;
  readonly lines: readonly VenueSceneLine[];
  readonly choices: readonly { readonly id: string; readonly textJa: string; readonly decline: boolean }[];
}

const unit = (seed: bigint, ...parts: readonly (string | number)[]) => Number(hash64(seed, 'venue-scene', ...parts) % 1000000n) / 1000000;

/** Her stage in a scene. @see docs/02 §11.13 */
export function sceneStage(level: number, dating: boolean, romance: number, s: SceneLines): SceneStage {
  if (dating && romance >= 2) return 'LOVER';
  return level >= s.stages.BOND ? 'BOND' : level >= s.stages.CLOSE ? 'CLOSE' : 'FRIEND';
}

/** The stage's lines a setting allows, falling back to the stage below when none is written. */
function linesAt(by: Partial<Record<SceneStage, readonly SceneLine[]>> | undefined, stage: SceneStage, romance: number): readonly SceneLine[] {
  const order: readonly SceneStage[] = ['LOVER', 'BOND', 'CLOSE', 'FRIEND'];
  for (const st of order.slice(order.indexOf(stage))) {
    const ok = (by?.[st] ?? []).filter((l) => (l.romance ?? 0) <= romance);
    if (ok.length) return ok;
  }
  return [];
}

/** The scene of a visit. @see docs/02 §11.13 */
export function venueScene(o: VenueSceneInput, s: SceneLines): VenueScene {
  const stage = sceneStage(o.partner.level, o.partner.dating, o.romance, s);
  const key = [o.date, o.slot, o.venue, o.partner.playerId] as const;
  const pick = <T>(xs: readonly T[], part: string): T | undefined => (xs.length ? xs[Math.min(xs.length - 1, Math.floor(unit(o.seed, part, ...key) * xs.length))] : undefined);
  const say = (speaker: VenueSceneLine['speaker'], l: SceneLine | undefined): VenueSceneLine[] => (l ? [{ speaker, textJa: l.textJa, ...(l.expression ? { expression: l.expression } : {}) }] : []);
  const personality = s.personality[o.partner.personality as keyof SceneLines['personality']];
  const gm = pick(s.gm[stage] ?? [], 'gm');
  return {
    stage,
    lines: [
      ...say('NARRATION', pick(linesAt(s.intro[o.venue], stage, o.romance), 'intro')),
      ...say('A', pick(linesAt(s.place[o.venue], stage, o.romance), 'place')),
      ...say('A', pick(linesAt(personality, stage, o.romance), 'personality')),
      ...(gm ? [{ speaker: 'GM' as const, textJa: gm }] : []),
    ],
    choices: (s.choices[stage] ?? []).map((c) => ({ id: c.id, textJa: c.textJa, decline: c.decline ?? false })),
  };
}

/** What a choice does: the affinity size on top of the visit's (none for the declining one), her reply. @see docs/02 §11.13 */
export function venueChoice(o: VenueSceneInput, choiceId: string | undefined, s: SceneLines): { readonly choice: SceneChoice; readonly affinity?: 'S' | 'M' | 'L'; readonly reply: readonly VenueSceneLine[] } {
  const stage = sceneStage(o.partner.level, o.partner.dating, o.romance, s);
  const cs = s.choices[stage] ?? [];
  const choice = cs.find((c) => c.id === choiceId) ?? cs.find((c) => c.decline) ?? cs[0]!;
  const liked = !choice.likedBy || choice.likedBy.includes(o.partner.personality as (typeof choice.likedBy)[number]);
  const lines = liked ? choice.reply : (choice.otherReply ?? choice.reply);
  const l = lines[Math.min(lines.length - 1, Math.floor(unit(o.seed, 'reply', o.date, o.slot, o.venue, o.partner.playerId) * lines.length))]!;
  return {
    choice,
    ...(liked && choice.affinity && !choice.decline ? { affinity: choice.affinity } : {}),
    reply: [{ speaker: 'A', textJa: l.textJa, ...(l.expression ? { expression: l.expression } : {}) }],
  };
}
