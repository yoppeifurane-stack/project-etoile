/**
 * The collab request's prompt (ADR-016, docs/11 §11, T12-09): the style block, the gacha SSR
 * key-art finish, the attachment order (image 1 is A, image 2 is B), the two women's looks and
 * FACE SHEETs, the scene, the outfit with how much it covers, the pose, the composition, the team
 * colours, and the rules (two fictional adults of 20, no likeness of a real person, opaque fabric,
 * the fan-service level's coverage, no nudity and no sexual act). English only; the game copies
 * it and never sends it anywhere (rule 8).
 * @see docs/11_art_pipeline.md §11, docs/02_gdd.md §10.11
 */
import { colorName, positionEn } from './prompt.ts';

export interface CollabPerson {
  /** Her name in English (first and last). */
  readonly name: string;
  readonly position: string;
  /** Her looks in English (content `looks.en`). */
  readonly looks: string;
  /** The user's FACE SHEET (T7-17), if any. */
  readonly faceSheet?: string | undefined;
}

export interface CollabPromptInput {
  /** The style block (the user's memorial style, else the template's). */
  readonly style: string;
  readonly a: CollabPerson;
  readonly b: CollabPerson;
  readonly scene: string;
  readonly place: string;
  /** The season's words ('' for any season). */
  readonly season: string;
  readonly outfit: string;
  readonly cover: string;
  readonly pose: string;
  readonly framing: string;
  readonly rarity: 'R' | 'SR' | 'SSR';
  /** The fan-service level (0–3) the request was made at. */
  readonly fanService: number;
  readonly colors: { readonly primary: string; readonly secondary: string };
}

/** The finish shared by every collab picture: the gacha SSR key art's look (docs/11 §11). */
export const COLLAB_FINISH =
  'FINISH — GACHA SSR KEY ART\nThe same finish as the game\'s gacha SSR key art: a premium full-color splash illustration with rich saturated color, luminous rim light, soft bloom and a few sparkle accents, crisp detail on faces, hair and fabric, and a clean, readable silhouette for both characters.';

const RARITY: Readonly<Record<CollabPromptInput['rarity'], string>> = {
  R: 'a warm, natural everyday moment',
  SR: 'a polished special moment with a little extra drama in the light',
  SSR: 'a spectacular showcase moment, the most dramatic light and atmosphere',
};

const person = (label: 'A' | 'B', p: CollabPerson) => {
  const face = p.faceSheet?.trim();
  return `CHARACTER ${label} — ${p.name}: adult woman, 20 years old, professional American football ${positionEn(p.position)}; ${p.looks}${face ? `; FACE SHEET (keep this exact face): ${face}` : ''}`;
};

/** The prompt of a collab request. @see docs/11 §11 */
export function collabPrompt(i: CollabPromptInput): string {
  const scene = [i.scene, i.place, i.season].filter((s) => s.trim() !== '').join(', ');
  return [
    i.style.trim(),
    COLLAB_FINISH,
    `ATTACHED REFERENCES: two reference pictures are attached. Image 1 is character A (${i.a.name}); image 2 is character B (${i.b.name}). Draw these two women together, keeping each one's face, hair and build from her reference picture.`,
    person('A', i.a),
    person('B', i.b),
    `SCENE: ${scene}. Mood: ${RARITY[i.rarity]}.`,
    `OUTFIT: ${i.outfit}. Coverage: ${i.cover}.`,
    `POSE: ${i.pose}. They are close friends and teammates; friendly, affectionate gestures only.`,
    `COMPOSITION: ${i.framing}. Both faces clearly visible.`,
    `Team colors where team clothing appears: ${colorName(i.colors.primary, 'en')} (${i.colors.primary}) and ${colorName(i.colors.secondary, 'en')} (${i.colors.secondary}), with white and gold accents; a small gold star as the only emblem. No real league or team logos, no text or watermark.`,
    `RULES: Both characters are fictional adults, 20 years old, and must not resemble any real person. All fabric is opaque. The clothing covers at least as much as described above (fan-service level ${i.fanService} of 3) and never less. No nudity, no sexual acts and no sexual touching.`,
  ].filter((s) => s !== '').join('\n\n');
}
